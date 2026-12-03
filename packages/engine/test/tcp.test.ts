import { beforeEach, describe, expect, it } from 'vitest';
import { Pc, PcShell, Router, Switch, Topology, parseFlow, resetMacAllocator, runTraffic, type FlowResult } from '../src';
import { ios } from './helpers';

/** PHONE (marks EF) and PC2 on SW1, R1, a WAN link to R2 at `speed`, and SRV behind R2. */
function wan(speed = '10') {
  resetMacAllocator();
  const net = new Topology();
  const sw = net.add(new Switch('SW1'));
  const r1 = net.add(new Router('R1'));
  const r2 = net.add(new Router('R2'));
  const phone = net.add(new Pc('PHONE'));
  const pc = net.add(new Pc('PC2'));
  const srv = net.add(new Pc('SRV'));
  net.connect(phone.nic, sw.iface('g0/1'));
  net.connect(pc.nic, sw.iface('g0/2'));
  net.connect(r1.iface('g0/0'), sw.iface('g0/8'));
  net.connect(r1.iface('g0/1'), r2.iface('g0/1'));
  net.connect(srv.nic, r2.iface('g0/0'));
  phone.configure('192.168.1.10', 24, '192.168.1.1');
  pc.configure('192.168.1.20', 24, '192.168.1.1');
  srv.configure('172.16.0.10', 24, '172.16.0.1');
  phone.marking = 46;
  ios(r1, `conf t\nint g0/0\nip address 192.168.1.1 255.255.255.0\nno shut\nint g0/1\nip address 10.0.0.1 255.255.255.252\nspeed ${speed}\nno shut\nip route 0.0.0.0 0.0.0.0 10.0.0.2`);
  ios(r2, `conf t\nint g0/0\nip address 172.16.0.1 255.255.255.0\nno shut\nint g0/1\nip address 10.0.0.2 255.255.255.252\nspeed ${speed}\nno shut\nip route 192.168.1.0 255.255.255.0 10.0.0.1`);
  return { net, sw, r1, r2, phone, pc, srv, ph: new PcShell(phone), p2: new PcShell(pc) };
}

function flow(results: FlowResult[], name: string): FlowResult {
  return results.find((r) => r.flow.name === name)!;
}

describe('TCP flows', () => {
  let t: ReturnType<typeof wan>;
  beforeEach(() => (t = wan()));

  it('takes its fair share when alone, and backs off instead of flooding', () => {
    t.p2.execute('traffic add BULK 172.16.0.10 rate 100000 tcp 80');
    const r = runTraffic(t.net);
    const bulk = flow(r.flows, 'BULK');
    // The 10 Mbps link is the bottleneck: TCP fills it, but offers only what the window allows.
    expect(bulk.deliveredBps).toBeGreaterThan(9_000_000);
    expect(bulk.offeredBps).toBeLessThan(11_000_000);
    expect(bulk.lossPct).toBeLessThan(2);
    expect(bulk.tcp!.backoffs).toBeGreaterThan(3);
    expect(r.stages.find((s) => s.dir === 'output' && s.iface.name === 'GigabitEthernet0/1')!.utilization).toBeGreaterThan(90);
    expect(r.tcpSync).toBeUndefined();
  });

  it('stays at its own rate when the path has room', () => {
    t.p2.execute('traffic add WEB 172.16.0.10 rate 2000 tcp 443');
    const web = flow(runTraffic(t.net).flows, 'WEB');
    expect(web.deliveredBps).toBeCloseTo(2_000_000, -4);
    expect(web.tcp!.backoffs).toBe(0);
    // The window stops growing once it covers the rate (application-limited).
    expect(web.tcp!.avgWindow).toBeLessThan(50_000);
  });

  it('is starved by UDP that does not back off', () => {
    t.p2.execute('traffic add WEB 172.16.0.10 rate 100000 tcp 80');
    t.ph.execute('traffic add FLOOD 172.16.0.10 rate 9500 udp 5000');
    const r = runTraffic(t.net).flows;
    expect(flow(r, 'FLOOD').deliveredBps).toBeGreaterThan(9_000_000);
    expect(flow(r, 'WEB').deliveredBps).toBeLessThan(1_000_000);
    const text = t.ph.execute('traffic run');
    expect(text).toMatch(/TCP congestion control:\n {2}WEB: window halved \d+ times, average window \d+ KB, resent \d+ kbps/);
  });

  it('synchronizes under tail drop, and WRED breaks the lockstep', () => {
    for (const n of ['A', 'B', 'C']) t.p2.execute(`traffic add ${n} 172.16.0.10 rate 100000 tcp 80 rtt 100`);
    const fifo = runTraffic(t.net, { seconds: 30 });
    expect(fifo.tcpSync!.flows).toBe(3);
    expect(fifo.tcpSync!.synchronized).toBe(fifo.tcpSync!.events);
    expect(t.ph.execute('traffic run 30')).toMatch(/all 3 TCP flows backed off together in \d+ \(100%\): global synchronization/);
    ios(t.r1, 'conf t\npolicy-map WRED\nclass class-default\nrandom-detect\nint g0/1\nservice-policy output WRED');
    const wred = runTraffic(t.net, { seconds: 30 });
    expect(wred.tcpSync!.synchronized / wred.tcpSync!.events).toBeLessThan(0.5);
    const queue = (r: typeof fifo) => r.stages.find((s) => s.dir === 'output' && s.iface.device === t.r1)!.avgQueue;
    expect(queue(wred)).toBeLessThan(queue(fifo));
  });

  it('parses and lists the round-trip time', () => {
    expect(t.p2.execute('traffic add WEB 172.16.0.10 rate 2000 tcp 443 rtt 80')).toContain('TCP 443    1500 bytes  DSCP default, RTT 80 ms');
    expect(t.p2.execute('traffic add V 172.16.0.10 rate 64 udp 5000')).not.toContain('RTT');
    expect(t.p2.execute('traffic add V 172.16.0.10 rate 64 udp 5000 rtt 50')).toBe('rtt applies to TCP flows only.');
    expect(t.p2.execute('traffic add W 172.16.0.10 rate 64 tcp 80 rtt 0')).toBe('Bad value for rtt in ms (1-1000).');
    expect(parseFlow('Z', '10.0.0.1', ['rate', '64', 'tcp', '80', 'rtt', '20'])).toMatchObject({ protocol: 'tcp', rttMs: 20 });
    expect(t.p2.execute('traffic')).toContain('RTT 80 ms');
  });

  it('backs off when a policer drops it', () => {
    t = wan('auto');
    t.p2.execute('traffic add BULK 172.16.0.10 rate 50000 tcp 80');
    ios(t.r2, 'conf t\npolicy-map ISP\nclass class-default\npolice 5000000\nint g0/1\nservice-policy input ISP');
    const bulk = flow(runTraffic(t.net).flows, 'BULK');
    expect(bulk.tcp!.backoffs).toBeGreaterThan(3);
    expect(bulk.deliveredBps).toBeLessThan(5_200_000);
    expect(bulk.deliveredBps).toBeGreaterThan(2_000_000);
  });
});
