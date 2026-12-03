import { beforeEach, describe, expect, it } from 'vitest';
import { CliSession, Pc, PcShell, Router, Switch, Topology, resetMacAllocator } from '../src';
import { ios } from './helpers';

/** PC1 - SW1 - R1 - R2, with OSPF between the routers. */
function net() {
  resetMacAllocator();
  const t = new Topology();
  const r1 = t.add(new Router('R1'));
  const r2 = t.add(new Router('R2'));
  const sw = t.add(new Switch('SW1'));
  const pc = t.add(new Pc('PC1'));
  t.connect(pc.nic, sw.iface('g0/1'));
  t.connect(sw.iface('g0/8'), r1.iface('g0/0'));
  t.connect(r1.iface('g0/1'), r2.iface('g0/1'));
  pc.configure('192.168.1.10', 24, '192.168.1.1');
  ios(r1, 'conf t\nint g0/0\nip address 192.168.1.1 255.255.255.0\nno shut\nint g0/1\nip address 10.0.12.1 255.255.255.252\nno shut\nrouter ospf 1\nnetwork 0.0.0.0 255.255.255.255 area 0');
  ios(r2, 'conf t\nint g0/1\nip address 10.0.12.2 255.255.255.252\nno shut\nint lo0\nip address 2.2.2.2 255.255.255.255\nrouter ospf 1\nnetwork 0.0.0.0 255.255.255.255 area 0');
  return { t, r1, r2, sw, pc };
}

function console(device: Router | Switch): (...lines: string[]) => string {
  const s = new CliSession(device, { loggedIn: true });
  s.execute('enable');
  return (...lines) => lines.map((l) => s.execute(l)).at(-1)!;
}

describe('reload', () => {
  let n: ReturnType<typeof net>;
  beforeEach(() => (n = net()));

  it('offers to save, reloads from the startup-config, and keeps the device and its cables', () => {
    const run = console(n.r1);
    const id = n.r1.id;
    expect(run('reload')).toBe('');
    expect(run('yes')).toBe('Building configuration...\n[OK]');
    const out = run('');
    expect(out).toContain('%SYS-5-RELOAD: Reload requested by console. Reload Reason: Reload Command.');
    expect(out).toContain('System Bootstrap');
    expect(out).toContain('Press RETURN to get started!');
    expect(n.r1.id).toBe(id);
    expect(n.r1.hostname).toBe('R1');
    expect(n.r1.bootCount).toBe(1);
    // Back at user EXEC, with the saved configuration running and OSPF back up.
    expect(run('show ip route')).toMatch(/O\s+2\.2\.2\.2/);
    n.pc.ping('2.2.2.2', 3);
    n.t.run();
    const pings = n.pc.ping('2.2.2.2', 2);
    n.t.run();
    expect(pings.some((r) => r.success)).toBe(true);
    expect(run('enable', 'show version')).toMatch(/Last reload reason: Reload Command[\s\S]*Configuration register is 0x2102/);
  });

  it('loses what was never saved', () => {
    const run = console(n.r1);
    run('copy running-config startup-config', '');
    run('conf t', 'hostname EDGE', 'interface loopback 9', 'ip address 9.9.9.9 255.255.255.255', 'end');
    expect(run('reload')).toBe('');
    expect(run('no')).toBe('');
    run('');
    expect(n.r1.hostname).toBe('R1');
    expect(n.r1.findIface('Loopback9')).toBeUndefined();
  });

  it('does not reload when the confirmation is refused', () => {
    const run = console(n.r1);
    run('write memory');
    run('reload');
    expect(run('n')).toBe('');
    expect(n.r1.bootCount).toBe(0);
  });

  it('boots a device with no startup-config into the setup dialog', () => {
    const run = console(n.r1);
    run('reload', 'no');
    const out = run('');
    expect(out).toContain('--- System Configuration Dialog ---');
    const s = new CliSession(n.r1);
    expect(n.r1.hostname).toBe('Router');
    expect(n.r1.iface('g0/0').adminUp).toBe(false);
    // Our console was waiting on the dialog.
    expect(run('maybe')).toContain("Please answer 'yes' or 'no'");
    expect(run('no')).toContain('Press RETURN to get started!');
    expect(s.prompt).toBe('Router>');
  });

  it('answers yes to setup by explaining it is not simulated', () => {
    const run = console(n.r1);
    run('reload', 'n', '');
    expect(run('yes')).toContain('Setup mode is not part of the simulator');
  });

  it('erases the startup-config and reloads to factory defaults', () => {
    const run = console(n.r1);
    run('write memory');
    run('erase startup-config', '');
    expect(run('show startup-config')).toBe('startup-config is not present');
    run('reload', '', 'no');
    expect(n.r1.hostname).toBe('Router');
    expect(n.r1.ospf.size).toBe(0);
    expect(ios(n.r2, 'show ip ospf neighbor')).not.toContain('FULL');
  });

  it('closes telnet sessions into the device when it reloads', () => {
    ios(n.r1, 'conf t\nline vty 0 4\npassword cisco\nlogin\ntransport input telnet\nenable secret class\nend\nwrite memory');
    const pc = new PcShell(n.pc);
    pc.execute('telnet 192.168.1.1');
    pc.execute('cisco');
    pc.execute('enable');
    pc.execute('class');
    expect(pc.prompt).toBe('R1#');
    expect(pc.execute('reload')).toBe('');
    expect(pc.execute('')).toContain('[Connection to 192.168.1.1 closed by foreign host]');
    expect(pc.prompt).toBe('C:\\>');
    // The console, meanwhile, prints the boot when it next looks.
    expect(n.r1.bootCount).toBe(1);
  });

  it('drops a telnet session that was idle when another session reloaded the device', () => {
    ios(n.r1, 'conf t\nline vty 0 4\npassword cisco\nlogin\nend\nwrite memory');
    const pc = new PcShell(n.pc);
    pc.execute('telnet 192.168.1.1');
    pc.execute('cisco');
    expect(pc.prompt).toBe('R1>');
    const run = console(n.r1);
    run('reload', '');
    expect(pc.drain()).toBe('[Connection to 192.168.1.1 closed by foreign host]');
    expect(pc.drain()).toBe('');
  });

  it('shows the boot on the console when the device reloaded from elsewhere', () => {
    ios(n.r1, 'conf t\nline con 0\npassword cisco\nlogin\nend\nwrite memory');
    const s = new CliSession(n.r1, { loggedIn: true });
    expect(s.drain()).toBe('');
    n.r1.reload();
    const out = s.drain();
    expect(out).toContain('Press RETURN to get started!');
    expect(out).toContain('User Access Verification');
    expect(s.prompt).toBe('Password: ');
    expect(s.execute('cisco')).toBe('');
    expect(s.prompt).toBe('R1>');
  });

  it('a session that types after a reload sees the boot instead', () => {
    ios(n.r1, 'write memory');
    const s = new CliSession(n.r1, { loggedIn: true });
    n.r1.reload();
    expect(s.execute('show version')).toContain('Press RETURN to get started!');
    expect(s.prompt).toBe('R1>');
  });
});

describe('scheduled reloads', () => {
  let n: ReturnType<typeof net>;
  beforeEach(() => (n = net()));

  it('schedules, shows and cancels a reload', () => {
    const run = console(n.r1);
    expect(run('show reload')).toBe('No reload is scheduled.');
    expect(run('reload cancel')).toBe('%No reload is scheduled.');
    expect(run('reload in 10')).toBe('');
    expect(run('no')).toMatch(/^Reload scheduled for 00:10:00 UTC Mon Mar 1 1993 \(in 10 minutes\) by console$/);
    expect(run('')).toBe('');
    expect(run('show reload')).toMatch(/^Reload scheduled for .* \(in 10 minutes\) by console$/);
    expect(run('reload cancel')).toContain('--- SHUTDOWN ABORTED ---');
    expect(run('show reload')).toBe('No reload is scheduled.');
  });

  it('fires once the clock reaches it, rolling back unsaved changes', () => {
    const run = console(n.r1);
    run('write memory');
    run('reload in 1:30 safety net', '');
    expect(run('show reload')).toMatch(/\(in 1 hour and 30 minutes\) by console\nReload reason: safety net/);
    run('conf t', 'int g0/1', 'shutdown', 'end');
    expect(n.t.advance(60_000)).toBe(true);
    expect(n.r1.bootCount).toBe(0);
    expect(run('show reload')).toMatch(/\(in 1 hour and 29 minutes\)/);
    n.t.advance(89 * 60_000);
    expect(n.r1.bootCount).toBe(1);
    expect(n.r1.iface('g0/1').adminUp).toBe(true);
    expect(n.r2.routingTable().some((r) => r.network === '192.168.1.0')).toBe(true);
    const boot = run('');
    expect(boot).toMatch(/^\*\*\*\n\*\*\* --- SHUTDOWN NOW ---\n\*\*\*\n\n%SYS-5-RELOAD: Reload requested by console\. Reload Reason: safety net\.\n/);
    expect(boot).toContain('Press RETURN to get started!');
  });

  it('declining the confirmation schedules nothing', () => {
    const run = console(n.r1);
    run('write memory', 'reload in 5');
    run('n');
    expect(n.r1.scheduledReload).toBeUndefined();
  });

  it('schedules with reload at, today or tomorrow, or on a date', () => {
    const run = console(n.r1);
    run('write memory');
    run('reload at 02:30', '');
    expect(run('show reload')).toMatch(/Reload scheduled for 02:30:00 UTC Mon Mar 1 1993 \(in 2 hours and 30 minutes\)/);
    run('reload cancel');
    n.t.advance(3 * 3_600_000);
    run('reload at 02:30', '');
    expect(run('show reload')).toMatch(/02:30:00 UTC Tue Mar 2 1993 \(in 23 hours and 30 minutes\)/);
    run('reload at 08:00 5 Mar maintenance', '');
    expect(run('show reload')).toMatch(/08:00:00 UTC Fri Mar 5 1993 .*\nReload reason: maintenance/);
    run('reload at 08:00 Mar 4', '');
    expect(run('show reload')).toMatch(/Thu Mar 4 1993/);
    expect(run('reload at 25:00')).toContain('% Invalid input');
    expect(run('reload in 0')).toContain('24 days');
    expect(run('reload in 1:75')).toContain('% Invalid input');
    expect(run('reload in soon')).toContain('% Invalid input');
    expect(run('reload at 08:00 1 Feb')).toContain('24 days');
  });
});

describe('configuration register and ROMMON', () => {
  let n: ReturnType<typeof net>;
  beforeEach(() => (n = net()));

  it('0x2142 boots ignoring the startup-config, which is still there', () => {
    const run = console(n.r1);
    run('conf t', 'enable secret forgotten', 'config-register 0x2142', 'end');
    expect(run('show running-config')).toContain('config-register 0x2142');
    expect(run('show version')).toContain('Configuration register is 0x2102 (will be 0x2142 at next reload)');
    run('write memory');
    expect(run('conf t', 'config-register 0x2102', 'end', 'reload')).toBe('');
    run('n');
    run('');
    expect(n.r1.hostname).toBe('R1');
    // Applying the saved config set the register back to 0x2142 for the next boot.
    expect(n.r1.nextConfigRegister).toBe(0x2142);
  });

  it('recovers a lost password through ROMMON', () => {
    ios(n.r1, 'conf t\nenable secret forgotten\nline con 0\npassword lost\nlogin\nend\nwrite memory');
    n.r1.reload();
    const s = new CliSession(n.r1);
    expect(s.prompt).toBe('Password: ');
    const rommon = s.sendBreak();
    expect(rommon).toContain('monitor: command "boot" aborted due to user interrupt');
    expect(s.prompt).toBe('rommon 1 > ');
    expect(n.r1.iface('g0/1').isUp).toBe(false);
    expect(s.execute('confreg')).toContain('0x2102');
    expect(s.execute('confreg 0x2142')).toContain('You must reset or power cycle');
    expect(s.execute('confreg 2142')).toContain('bad configuration register');
    expect(s.execute('dir flash:')).toContain('c2900-universalk9');
    expect(s.execute('help')).toContain('confreg');
    expect(s.execute('frobnicate')).toBe('monitor: command "frobnicate" not found');
    expect(s.execute('')).toBe('');
    expect(s.prompt).toBe('rommon 7 > ');
    const boot = s.execute('reset');
    expect(boot).toContain('System Configuration Dialog');
    expect(s.execute('no')).toContain('Press RETURN');
    expect(s.prompt).toBe('Router>');
    expect(s.execute('enable')).toBe('');
    expect(s.prompt).toBe('Router#');
    s.execute('copy startup-config running-config');
    s.execute('');
    expect(s.prompt).toBe('R1#');
    for (const line of ['conf t', 'enable secret NewSecret1', 'line con 0', 'password N3w', 'exit', 'config-register 0x2102', 'end', 'copy running-config startup-config', '']) s.execute(line);
    expect(n.r1.startupConfig).toContain('hostname R1');
    expect(n.r1.nextConfigRegister).toBe(0x2102);
    expect(s.execute('show version')).toContain('Configuration register is 0x2142 (will be 0x2102 at next reload)');
  });

  it('ignores a break outside the boot window, on a switch, or over telnet', () => {
    const s = new CliSession(n.r1, { loggedIn: true });
    n.t.advance(61_000);
    expect(s.sendBreak()).toBe('');
    expect(new CliSession(n.sw, { loggedIn: true }).sendBreak()).toBe('');
    expect(new CliSession(n.r2, { remote: true, privilege: 15 }).sendBreak()).toBe('');
    expect(n.r1.inRommon).toBe(false);
  });

  it('boots the image named by boot system, or falls back to the first one', () => {
    const run = console(n.r1);
    run('conf t', 'boot system flash:c2900-universalk9-mz.SPA.157-3.M3.bin', 'boot system flash missing.bin', 'end');
    expect(run('show running-config')).toMatch(/boot-start-marker\nboot system flash:c2900-universalk9-mz\.SPA\.157-3\.M3\.bin\nboot system flash:missing\.bin\nboot-end-marker/);
    expect(run('conf t', 'boot system tftp:x.bin')).toContain('% Invalid input');
    run('end', 'conf t', 'no boot system', 'boot system flash:missing.bin', 'end', 'write memory', 'reload', '');
    expect(n.r1.bootText).toContain('boot: cannot load "flash:missing.bin"');
    expect(n.r1.bootImage).toBe('c2900-universalk9-mz.SPA.157-3.M3.bin');
  });
});

describe('switch reloads and vlan.dat', () => {
  let n: ReturnType<typeof net>;
  beforeEach(() => (n = net()));

  it('keeps VLANs after erase startup-config, until vlan.dat is deleted', () => {
    const run = console(n.sw);
    run('conf t', 'vlan 10', 'name SALES', 'end', 'write memory');
    run('erase startup-config', '');
    run('reload', '', 'no');
    expect(n.sw.hostname).toBe('Switch');
    expect(n.sw.vlans.get(10)).toBe('SALES');
    const s = console(n.sw);
    expect(s('dir flash:')).toContain('vlan.dat');
    expect(s('delete flash:vlan.dat')).toBe('');
    expect(s('dir flash:')).not.toContain('vlan.dat');
    expect(n.sw.vlans.has(10)).toBe(true);
    s('reload', '');
    expect(n.sw.vlans.has(10)).toBe(false);
    expect(n.sw.hasVlanDat).toBe(true);
  });

  it('rewrites vlan.dat when the VLANs change after it was deleted', () => {
    const run = console(n.sw);
    run('delete flash:vlan.dat');
    run('conf t', 'vlan 20', 'end');
    expect(n.sw.hasVlanDat).toBe(true);
    run('reload', 'no', '');
    expect(n.sw.vlans.has(20)).toBe(true);
  });

  it('recovers errdisabled ports when the recovery timer runs out', () => {
    ios(n.sw, 'conf t\nerrdisable recovery cause bpduguard\nerrdisable recovery interval 30\nint g0/1\nspanning-tree bpduguard enable');
    const port = n.sw.iface('g0/1');
    (n.sw as unknown as { errDisable(p: typeof port, r: string): void }).errDisable(port, 'bpduguard');
    expect(port.errDisabled).toBe('bpduguard');
    n.t.advance(10_000);
    expect(port.errDisabled).toBe('bpduguard');
    n.t.advance(25_000);
    expect(port.errDisabled).toBeUndefined();
  });
});

describe('VTY access-class', () => {
  it('refuses Telnet from sources the ACL denies, and is saved with the lines', () => {
    const { r1, pc } = net();
    ios(r1, 'conf t\nline vty 0 4\npassword cisco\nlogin\naccess-class ADMIN in');
    const shell = new PcShell(pc);
    // An access class that names a missing ACL lets everyone in, as on IOS.
    expect(shell.execute('telnet 192.168.1.1')).toContain('User Access Verification');
    shell.execute('cisco');
    shell.execute('exit');
    ios(r1, 'conf t\nip access-list standard ADMIN\npermit host 192.168.1.99');
    expect(shell.execute('telnet 192.168.1.1')).toContain('% Connection refused by remote host');
    expect(ios(r1, 'show running-config')).toContain('line vty 0 4\n password cisco\n login\n access-class ADMIN in');
    expect(console(r1)('conf t', 'line con 0', 'access-class ADMIN in')).toContain('% Invalid input');
    ios(r1, 'conf t\nline vty 0 4\nno access-class ADMIN in');
    expect(shell.execute('telnet 192.168.1.1')).toContain('User Access Verification');
  });
});
