import { beforeEach, describe, expect, it } from 'vitest';
import { CliSession, Pc, PcShell, Router, Server, ServerShell, Switch, Topology, compileFilter, resetMacAllocator, summarize, synSchedule, type Shell } from '../src';
import { ios } from './helpers';

/** PC1 and SRV on SW1 behind R1's Gi0/0; R2 (10.0.12.2) behind R1's Gi0/1. */
function office() {
  resetMacAllocator();
  const net = new Topology();
  const sw = net.add(new Switch('SW1'));
  const r1 = net.add(new Router('R1'));
  const r2 = net.add(new Router('R2'));
  const pc = net.add(new Pc('PC1'));
  const srv = net.add(new Server('SRV'));
  net.connect(pc.nic, sw.iface('g0/1'));
  net.connect(srv.nic, sw.iface('g0/3'));
  net.connect(r1.iface('g0/0'), sw.iface('g0/2'));
  net.connect(r1.iface('g0/1'), r2.iface('g0/0'));
  pc.configure('192.168.1.10', 24, '192.168.1.1');
  srv.configure('192.168.1.100', 24, '192.168.1.1');
  ios(r1, 'conf t\nint g0/0\nip address 192.168.1.1 255.255.255.0\nno shut\nint g0/1\nip address 10.0.12.1 255.255.255.252\nno shut\nline vty 0 4\npassword cisco\nlogin\ntransport input telnet');
  ios(r2, 'conf t\nint g0/0\nip address 10.0.12.2 255.255.255.252\nno shut\nip route 0.0.0.0 0.0.0.0 10.0.12.1\nline vty 0 4\npassword cisco\nlogin');
  return { net, sw, r1, r2, pc, srv };
}

function type(shell: Shell, ...lines: string[]): string[] {
  return lines.map((l) => shell.execute(l));
}

/** Info column of every TCP frame captured on one link, in order. */
function tcpInfo(net: Topology, between: string): string[] {
  const tcp = compileFilter('tcp');
  return net.trace.filter((e) => (e.from.startsWith(between) || e.to.startsWith(between)) && tcp(e.frame)).map((e) => `${summarize(e.frame).protocol} ${summarize(e.frame).info}`);
}

describe('TCP connections', () => {
  let t: ReturnType<typeof office>;
  beforeEach(() => (t = office()));

  it('opens with a three-way handshake and closes with FIN in each direction', () => {
    const pc = new PcShell(t.pc);
    t.net.trace.length = 0;
    expect(pc.execute('telnet 192.168.1.1')).toContain('Open');
    const handshake = tcpInfo(t.net, 'R1 Gi0/0');
    expect(handshake[0]).toMatch(/^TCP \d+ → 23 \[SYN\] Seq=0 Win=64240 Len=0 MSS=1460$/);
    expect(handshake[1]).toMatch(/^TCP 23 → \d+ \[SYN, ACK\] Seq=0 Ack=1 Win=4128 Len=0 MSS=1460$/);
    expect(handshake[2]).toMatch(/^TCP \d+ → 23 \[ACK\] Seq=1 Ack=1 Win=64240 Len=0$/);
    // The login travels in clear text.
    expect(handshake.some((l) => l.startsWith('TELNET') && l.includes('User Access Verification'))).toBe(true);
    pc.execute('cisco');
    expect(tcpInfo(t.net, 'R1 Gi0/0').some((l) => l === 'TELNET Telnet Data: cisco\\r\\n')).toBe(true);

    // Both ends see the connection.
    const r1 = new CliSession(t.r1, { loggedIn: true });
    r1.execute('enable');
    expect(r1.execute('show tcp brief')).toMatch(/192\.168\.1\.1\.23\s+192\.168\.1\.10\.\d+\s+ESTAB/);
    expect(new PcShell(t.pc).execute('netstat -an')).toMatch(/TCP {4}192\.168\.1\.10:\d+\s+192\.168\.1\.1:23\s+ESTABLISHED/);

    t.net.trace.length = 0;
    expect(pc.execute('exit')).toContain('[Connection to 192.168.1.1 closed by foreign host]');
    const teardown = tcpInfo(t.net, 'R1 Gi0/0').filter((l) => l.startsWith('TCP'));
    expect(teardown.map((l) => /\[(.*)\]/.exec(l)![1])).toEqual(['FIN, ACK', 'FIN, ACK', 'ACK']);
    // The router closed first, so it waits in TIME_WAIT; the PC's side is gone.
    expect(r1.execute('show tcp brief')).toContain('TIMEWAIT');
    expect(new PcShell(t.pc).execute('netstat -an')).not.toContain('192.168.1.1:23');
    t.net.advance(61_000);
    expect(r1.execute('show tcp brief')).not.toContain('TIMEWAIT');
    expect(r1.execute('show tcp brief all')).toMatch(/0\.0\.0\.0\.23\s+\*\.\*\s+LISTEN/);
  });

  it('shows an SSH session only as encrypted records', () => {
    ios(t.r1, 'conf t\nip domain-name ccna.lab\nusername admin privilege 15 secret Cisco123\nline vty 0 4\nlogin local\ntransport input ssh\nexit\ncrypto key generate rsa modulus 2048');
    const pc = new PcShell(t.pc);
    t.net.trace.length = 0;
    pc.execute('ssh -l admin 192.168.1.1');
    pc.execute('Cisco123');
    expect(pc.prompt).toBe('R1#');
    const lines = tcpInfo(t.net, 'R1 Gi0/0');
    expect(lines.some((l) => l.startsWith('SSHv2 Client: Encrypted packet'))).toBe(true);
    expect(lines.join('\n')).not.toContain('Cisco123');
  });

  it('answers a closed port with RST, ACK', () => {
    const r2 = new CliSession(t.r2, { loggedIn: true });
    r2.execute('enable');
    t.net.trace.length = 0;
    expect(r2.execute('telnet 192.168.1.1 80')).toContain('% Connection refused by remote host');
    expect(tcpInfo(t.net, 'R1 Gi0/1').map((l) => /\[(.*)\]/.exec(l)![1])).toEqual(['SYN', 'RST, ACK']);
  });

  it('times out after the SYN wait time when the reply has no way back', () => {
    // R2 loses its route back to the LAN: R1's SYN arrives, the SYN-ACK cannot leave.
    ios(t.r2, 'conf t\nno ip route 0.0.0.0 0.0.0.0 10.0.12.1');
    const r1 = new CliSession(t.r1, { loggedIn: true });
    r1.execute('enable');
    expect(r1.execute('telnet 10.0.12.2')).toContain('Open');
    r1.execute('exit');
    const pc = new PcShell(t.pc);
    const before = t.net.scheduler.now;
    expect(pc.execute('telnet 10.0.12.2')).toContain('% Connection timed out; remote host not responding');
    // Windows: SYNs at 0, 3 and 9 seconds, giving up at 21.
    expect(t.net.scheduler.now - before).toBeGreaterThanOrEqual(21_000);
    const syns = t.net.trace.filter((e) => e.from === 'R1 Gi0/1' && e.frame.payload.kind === 'tcp' && e.frame.payload.flags === 'syn' && e.frame.payload.src === '192.168.1.10');
    expect(syns.length).toBe(3);
    // R2 is left with a half-open connection.
    const r2 = new CliSession(t.r2, { loggedIn: true });
    r2.execute('enable');
    expect(r2.execute('show tcp brief')).toContain('SYNRCVD');
  });

  it('IOS waits ip tcp synwait-time, and no ip unreachables turns refusals into timeouts', () => {
    ios(t.r1, 'conf t\naccess-list 100 deny tcp any any eq telnet\naccess-list 100 permit ip any any\nint g0/1\nip access-group 100 in');
    const r2 = new CliSession(t.r2, { loggedIn: true });
    r2.execute('enable');
    expect(r2.execute('telnet 192.168.1.1')).toContain('% Destination unreachable; gateway or host down');
    ios(t.r1, 'conf t\nint g0/1\nno ip unreachables');
    expect(ios(t.r1, 'show ip interface g0/1')).toContain('ICMP unreachables are never sent');
    expect(ios(t.r1, 'show running-config')).toContain(' no ip unreachables');
    let before = t.net.scheduler.now;
    expect(r2.execute('telnet 192.168.1.1')).toContain('% Connection timed out; remote host not responding');
    expect(t.net.scheduler.now - before).toBeGreaterThanOrEqual(30_000);
    ios(t.r2, 'conf t\nip tcp synwait-time 5');
    expect(ios(t.r2, 'show running-config')).toContain('ip tcp synwait-time 5');
    before = t.net.scheduler.now;
    r2.execute('telnet 192.168.1.1');
    expect(t.net.scheduler.now - before).toBeLessThan(6_000);
    ios(t.r2, 'conf t\nno ip tcp synwait-time');
    expect(ios(t.r2, 'show running-config')).not.toContain('synwait');
    ios(t.r1, 'conf t\nint g0/1\nip unreachables');
    expect(r2.execute('telnet 192.168.1.1')).toContain('% Destination unreachable');
  });

  it('lets replies through an ACL with established, but not new connections', () => {
    // Inbound on R1's WAN side: only replies to connections the LAN opened.
    ios(t.r1, 'conf t\naccess-list 101 permit tcp any 192.168.1.0 0.0.0.255 established\nint g0/1\nip access-group 101 in');
    const pc = new PcShell(t.pc);
    expect(pc.execute('telnet 10.0.12.2')).toContain('Open');
    pc.execute('cisco');
    expect(pc.prompt).toBe('R2>');
    pc.execute('exit');
    const r2 = new CliSession(t.r2, { loggedIn: true });
    r2.execute('enable');
    expect(r2.execute('telnet 192.168.1.1')).toContain('% Destination unreachable');
    expect(ios(t.r1, 'show access-lists')).toMatch(/permit tcp any 192\.168\.1\.0 0\.0\.0\.255 established \(\d+ matches\)/);
  });

  it('serves web pages and file transfers over real connections that close afterwards', () => {
    const pc = new PcShell(t.pc);
    t.net.trace.length = 0;
    expect(pc.execute('curl http://192.168.1.100')).toContain('It works!');
    const web = t.net.trace.filter((e) => e.from === 'SW1 Gi0/3' || e.to === 'SW1 Gi0/3').map((e) => summarize(e.frame)).filter((s) => s.protocol === 'HTTP');
    expect(web.map((s) => s.info)).toEqual(['GET / HTTP/1.1', 'HTTP/1.1 200 OK']);
    expect(compileFilter('http && tcp.flags.push == 1')(t.net.trace.find((e) => summarize(e.frame).protocol === 'HTTP')!.frame)).toBe(true);
    expect(new PcShell(t.pc).execute('netstat -an')).toContain('TIME_WAIT');
    expect(new ServerShell(t.srv).execute('ss -tan')).toMatch(/LISTEN\s+0\s+0\s+0\.0\.0\.0:80/);

    const https = pc.execute('curl https://192.168.1.100');
    expect(https).toContain('It works!');
    expect(t.net.trace.some((e) => summarize(e.frame).protocol === 'TLSv1.2')).toBe(true);
  });

  it('Linux gives up after 127 seconds; curl says how long it waited', () => {
    ios(t.r1, 'conf t\naccess-list 110 deny tcp any any eq 443\naccess-list 110 permit ip any any\nint g0/1\nip access-group 110 out');
    const srv = new ServerShell(t.srv);
    expect(srv.execute('curl -k https://10.0.12.2/restconf/data')).toMatch(/^curl: \(7\) Failed to connect to 10\.0\.12\.2 port 443 after \d+ ms: No route to host$/);
    ios(t.r1, 'conf t\nint g0/0\nno ip unreachables');
    expect(srv.execute('curl -k https://10.0.12.2/restconf/data')).toBe("curl: (28) Failed to connect to 10.0.12.2 port 443 after 127000 ms: Couldn't connect to server");
    expect(srv.execute('curl -k https://10.0.12.1/restconf/data')).toMatch(/curl: \(7\) Failed to connect to 10\.0\.12\.1 port 443 after \d+ ms: Connection refused/);
    expect(synSchedule({ rto: 1000, retries: 6 })).toEqual({ resend: [1000, 3000, 7000, 15000, 31000, 63000], giveUp: 127000 });
    expect(synSchedule({ rto: 2000, giveUpMs: 30000 })).toEqual({ resend: [2000, 6000, 14000], giveUp: 30000 });
  });
});
