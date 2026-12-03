import { beforeEach, describe, expect, it } from 'vitest';
import { CliSession, Pc, PcShell, Router, Server, ServerShell, Switch, Topology, contextualDiff, hideKeys, incrementalDiff, parseConfig, replaceSteps, resetMacAllocator, type Shell } from '../src';
import { ios } from './helpers';

/** R1 between the LAN (PC1, the TFTP server SRV) and R2. */
function lab() {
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
  ios(r2, 'conf t\nint g0/0\nip address 10.0.12.2 255.255.255.252\nno shut\nip route 0.0.0.0 0.0.0.0 10.0.12.1');
  return { net, sw, r1, r2, pc, srv };
}

function console(d: Router): CliSession {
  const cli = new CliSession(d, { loggedIn: true });
  cli.execute('enable');
  return cli;
}

function type(shell: Shell, ...lines: string[]): string[] {
  return lines.map((l) => shell.execute(l));
}

describe('configuration archive', () => {
  let t: ReturnType<typeof lab>;
  beforeEach(() => (t = lab()));

  it('archives to flash on demand and on write memory, keeping the newest few', () => {
    const r1 = console(t.r1);
    expect(r1.execute('show archive')).toBe('Archive feature not enabled');
    expect(r1.execute('archive config')).toContain('%Archive path is not configured');
    type(r1, 'conf t', 'archive');
    expect(r1.prompt).toBe('R1(config-archive)#');
    expect(r1.execute('maximum 3')).toBe('% Please configure the archive path first');
    type(r1, 'path flash:$h-config', 'maximum 3', 'write-memory', 'end');
    expect(r1.execute('show archive')).toBe(
      ['The maximum archive configurations allowed is 3.', 'The next archive file will be named flash:R1-config-1', ' Archive #  Name', '   1', '   2', '   3'].join('\n'),
    );
    r1.execute('archive config');
    r1.execute('write memory');
    expect(r1.execute('show archive')).toContain('   2        flash:R1-config-2 <- Most Recent');
    expect(r1.execute('dir flash:')).toContain('R1-config-1');
    r1.execute('archive config');
    r1.execute('archive config');
    // Four archives with room for three: the first one is overwritten.
    const show = r1.execute('show archive');
    expect(show).toContain('   1        flash:R1-config-4 <- Most Recent');
    expect(show).toContain('The next archive file will be named flash:R1-config-5');
    expect(r1.execute('dir flash:')).not.toContain('R1-config-1');
    expect(r1.execute('more flash:R1-config-4')).toContain('hostname R1');
    const run = r1.execute('show running-config');
    expect(run).toContain('archive\n path flash:$h-config\n maximum 3\n write-memory\n!');
    // The settings survive a save and reload.
    r1.execute('write memory');
    r1.execute('reload');
    r1.execute('');
    expect(ios(t.r1, 'show running-config')).toContain('archive\n path flash:$h-config\n maximum 3\n write-memory');
    type(r1, '', 'enable', 'conf t', 'archive', 'no maximum', 'no write-memory', 'no path', 'end');
    expect(r1.execute('show archive')).toBe('Archive feature not enabled');
    type(r1, 'conf t', 'archive', 'path tftp://192.168.1.100/$h-config', 'end');
    expect(r1.execute('show archive')).toContain('The maximum archive configurations allowed is 14.');
    expect(type(r1, 'conf t', 'archive', 'maximum 2')[2]).toBe('% The maximum only applies to an archive path on flash');
    r1.execute('end');
    expect(r1.execute('archive config')).toBe('');
    expect(t.srv.files.get('R1-config-1')).toContain('hostname R1');
    type(r1, 'conf t', 'no archive', 'end');
    expect(r1.execute('show running-config')).not.toContain('archive');
  });

  it('archives every time-period minutes as the clock runs', () => {
    ios(t.r1, 'conf t\narchive\npath flash:backup-$h\ntime-period 10');
    t.net.advance(9 * 60_000);
    expect(t.r1.archive.list()).toEqual([]);
    t.net.advance(61_000);
    expect(t.r1.archive.list()).toEqual(['flash:backup-R1-1']);
    t.net.advance(20 * 60_000);
    expect(t.r1.archive.list()).toEqual(['flash:backup-R1-3', 'flash:backup-R1-2', 'flash:backup-R1-1']);
    ios(t.r1, 'conf t\narchive\nno time-period');
    t.net.advance(30 * 60_000);
    expect(t.r1.archive.count).toBe(3);
    // $t puts the time in the name.
    ios(t.r1, 'conf t\narchive\npath flash:$h-$t');
    ios(t.r1, 'archive config');
    expect(t.r1.archive.list()[0]).toMatch(/^flash:R1-Mar--1-\d\d-\d\d-\d\d-4$/);
  });

  it('compares configurations with contextual diffs', () => {
    const r1 = console(t.r1);
    expect(r1.execute('show archive config differences')).toBe('%Error opening nvram:/startup-config (No such file or directory)');
    r1.execute('write memory');
    expect(r1.execute('show archive config differences')).toBe('!No changes were found');
    type(r1, 'conf t', 'hostname EDGE', 'int g0/1', 'description to R2', 'exit', 'access-list 10 permit 192.168.1.0 0.0.0.255', 'end');
    expect(r1.execute('show archive config differences')).toBe(
      ['!Contextual Config Diffs:', '-hostname R1', 'interface GigabitEthernet0/1', ' +description to R2', '+hostname EDGE', '+access-list 10 permit 192.168.1.0 0.0.0.255'].join('\n'),
    );
    r1.execute('copy running-config flash:edge.cfg');
    r1.execute('');
    expect(r1.execute('show archive config differences nvram:startup-config flash:edge.cfg')).toContain('+hostname EDGE');
    expect(r1.execute('show archive config incremental-diffs nvram:startup-config')).toBe('!List of Commands:\nhostname R1\nend');
    expect(r1.execute('show archive config incremental-diffs flash:edge.cfg')).toBe('!No changes were found');
    expect(r1.execute('show archive config differences flash:nope')).toBe('%Error opening flash:/nope (No such file or directory)');
  });

  it('configure replace puts the running configuration back exactly', () => {
    const r1 = console(t.r1);
    type(r1, 'conf t', 'interface loopback 0', 'ip address 1.1.1.1 255.255.255.255', 'end', 'write memory');
    const saved = t.r1.startupConfig!;
    // Someone makes a mess: renames the router, changes an address, adds and edits ACLs and routes.
    type(
      r1,
      'conf t',
      'hostname MESS',
      'int g0/0',
      'ip address 192.168.1.254 255.255.255.0',
      'description wrong',
      'int g0/1',
      'shutdown',
      'int loopback 9',
      'ip address 9.9.9.9 255.255.255.255',
      'no interface loopback 0',
      'exit',
      'access-list 100 deny tcp any any eq telnet',
      'access-list 100 permit ip any any',
      'ip route 0.0.0.0 0.0.0.0 10.0.12.2',
      'ip access-list extended WEB',
      'permit tcp any any eq www',
      'end',
    );
    expect(r1.execute('configure replace nvram:startup-config')).toBe('');
    expect(r1.prompt).toContain('Enter Y if you are sure you want to proceed. ? [no]: ');
    const out = r1.execute('y');
    expect(out).toContain('Total number of passes: 1');
    expect(out).toContain('Rollback Done');
    expect(r1.prompt).toBe('R1#');
    expect(ios(t.r1, 'show archive config differences')).toBe('!No changes were found');
    expect(t.r1.startupConfig).toBe(saved);
    expect(t.r1.findIface('Loopback9')).toBeUndefined();
    expect(t.r1.findIface('GigabitEthernet0/1')!.adminUp).toBe(true);

    // `list` shows what it typed; `force` skips the question.
    r1.execute('copy running-config flash:good.cfg');
    r1.execute('');
    type(r1, 'conf t', 'access-list 100 permit tcp any any eq www', 'access-list 100 deny ip any any', 'end');
    type(r1, 'conf t', 'no access-list 100', 'access-list 100 permit ip any any', 'end', 'copy running-config flash:acl.cfg', '');
    type(r1, 'conf t', 'no access-list 100', 'access-list 100 deny tcp any any eq 22', 'access-list 100 permit ip any any', 'end');
    const listed = r1.execute('configure replace flash:acl.cfg list force');
    expect(listed).toContain('!Pass 1\n!List of Commands:\nno access-list 100\naccess-list 100 permit ip any any\nend');
    expect(ios(t.r1, 'show access-lists')).toBe('Extended IP access list 100\n    10 permit ip any any');
    expect(r1.execute('configure replace flash:missing.cfg')).toBe('%Error opening flash:/missing.cfg (No such file or directory)');
    expect(r1.execute('configure replace flash:good.cfg')).toBe('');
    expect(r1.execute('n')).toBe('');
    expect(ios(t.r1, 'show access-lists')).toContain('access list 100');
  });

  it('configure replace from a TFTP server, and reports lines it cannot apply', () => {
    t.srv.files.set('r1.cfg', 'hostname R1-NEW\n!\ninterface GigabitEthernet0/0\n ip address 192.168.1.1 255.255.255.0\n!\ninterface GigabitEthernet0/1\n ip address 10.0.12.1 255.255.255.252\n!\nfrobnicate everything\n!\nend\n');
    const r1 = console(t.r1);
    const out = r1.execute('configure replace tftp://192.168.1.100/r1.cfg force');
    expect(out).toContain('Total number of passes: 5');
    expect(out).toContain('frobnicate everything');
    expect(t.r1.hostname).toBe('R1-NEW');
    // The VTY password lines were not in the file, so they are gone.
    expect(ios(t.r1, 'show running-config')).not.toContain('password cisco');
  });

  it('rolls back after the revert timer unless the change is confirmed', () => {
    const r1 = console(t.r1);
    expect(r1.execute('configure terminal revert timer 5')).toContain('%Archive path is not configured');
    type(r1, 'conf t', 'archive', 'path flash:$h-config', 'end');
    expect(r1.execute('configure confirm')).toBe('% No Rollback Confirmed Change pending');
    // A risky change made from far away: an ACL that locks out telnet from R2's side.
    const out = r1.execute('configure terminal revert timer 5');
    expect(out).toContain('%ARCHIVE_DIFF-5-ROLLBK_CNFMD_CHG_BACKUP: Backing up current running config to flash:R1-config-1');
    expect(out).toContain('Scheduled to rollback to config flash:R1-config-1 in 5 minutes');
    expect(r1.prompt).toBe('R1(config)#');
    type(r1, 'access-list 1 deny any', 'int g0/1', 'ip access-group 1 in', 'end');
    expect(r1.execute('configure terminal revert timer 5')).toContain('a rollback is already pending');
    const r2 = console(t.r2);
    expect(r2.execute('telnet 10.0.12.1')).toContain('% Destination unreachable');
    t.net.advance(4 * 60_000 + 30_000);
    expect(t.r1.log.some((l) => l.includes('ROLLBK_CNFMD_CHG_WARNING_ABSTIMER'))).toBe(true);
    t.net.advance(31_000);
    expect(t.r1.revert).toBeUndefined();
    expect(t.r1.log.some((l) => l.includes('Start rolling to: flash:R1-config-1'))).toBe(true);
    expect(ios(t.r1, 'show running-config')).not.toContain('access-group');
    expect(r2.execute('telnet 10.0.12.1')).toContain('Open');
    r2.execute('cisco');
    r2.execute('exit');

    // Confirmed in time: the change stays.
    r1.execute('configure terminal revert timer 5');
    type(r1, 'int g0/1', 'description kept', 'end');
    expect(r1.execute('configure revert timer 10')).toContain('Reset Rollback Confirmed Change timer(absolute) to 10 minutes');
    r1.execute('configure confirm');
    t.net.advance(11 * 60_000);
    expect(ios(t.r1, 'show running-config')).toContain('description kept');

    // `configure revert now` goes back at once; `configure replace ... time` uses the same timer.
    r1.execute('configure terminal revert timer idle 3');
    type(r1, 'hostname NOW', 'end');
    t.net.advance(2 * 60_000);
    r1.execute('configure terminal');
    r1.execute('end');
    t.net.advance(2 * 60_000);
    expect(t.r1.hostname).toBe('NOW');
    expect(r1.execute('configure revert now')).toContain('Rollback to flash:R1-config-3 complete');
    expect(t.r1.hostname).toBe('R1');
    expect(r1.execute('configure revert now')).toBe('% No Rollback Confirmed Change pending');
    expect(r1.execute('configure revert timer 3')).toBe('% No Rollback Confirmed Change pending');
    r1.execute('copy running-config flash:base.cfg');
    r1.execute('');
    type(r1, 'conf t', 'hostname TEMP', 'end');
    expect(r1.execute('configure replace flash:base.cfg force time 2')).toContain('Rollback Done');
    expect(t.r1.hostname).toBe('R1');
    t.net.advance(3 * 60_000);
    expect(t.r1.hostname).toBe('TEMP');
  });

  it('logs configuration changes by session and user, and can hide keys', () => {
    ios(t.r1, 'conf t\nusername admin privilege 15 secret Cisco123\nline vty 0 4\nlogin local\nexit\narchive\nlog config\nlogging enable\nnotify syslog contenttype plaintext\nhidekeys');
    expect(ios(t.r1, 'show running-config')).toContain('archive\n log config\n  logging enable\n  notify syslog contenttype plaintext\n  hidekeys\n!');
    const pc = new PcShell(t.pc);
    type(pc, 'telnet 192.168.1.1', 'admin', 'Cisco123', 'conf t', 'int g0/1', 'description changed by admin', 'exit', 'enable secret NewSecret', 'end');
    const r1 = new CliSession(t.r1, { loggedIn: true, privilege: 15 });
    const log = r1.execute('show archive log config all');
    expect(log).toContain(' idx   sess           user@line      Logged command');
    expect(log).toMatch(/admin@vty0 {2}\|interface GigabitEthernet0\/1/);
    expect(log).toMatch(/admin@vty0 {2}\| description changed by admin/);
    expect(log).toContain('|enable secret *****');
    expect(t.r1.log.some((l) => l.includes('%PARSER-5-CFGLOG_LOGGEDCMD: User:admin  logged command:interface GigabitEthernet0/1'))).toBe(true);
    type(r1, 'conf t', 'archive', 'log config', 'logging size 2', 'no hidekeys', 'no notify syslog', 'path flash:x', 'end');
    expect(r1.execute('show archive log config all').split('\n')).toHaveLength(3);
    type(r1, 'conf t', 'archive', 'log config', 'no logging enable', 'exit', 'no log config', 'end');
    expect(r1.execute('show running-config')).not.toContain('log config');
    expect(hideKeys('snmp-server community s3cret RO')).toBe('snmp-server community ***** RO');
  });

  it('diffs and replace steps in isolation', () => {
    const a = parseConfig('hostname A\n!\ninterface Gi0/0\n ip address 1.1.1.1 255.0.0.0\n shutdown\n!\npolicy-map P\n class C\n  police 8000\nend');
    const b = parseConfig('hostname A\n!\ninterface Gi0/0\n ip address 1.1.1.1 255.0.0.0\n!\npolicy-map P\n class C\n  police 16000\nend');
    expect(contextualDiff(a, b)).toEqual(['interface Gi0/0', ' -shutdown', 'policy-map P', ' class C', '  -police 8000', '  +police 16000']);
    expect(incrementalDiff(b, a)).toEqual(['policy-map P', ' class C', '  police 16000']);
    expect(replaceSteps(a, b).map((s) => `${s.remove ? '-' : '+'}${[...s.parents, s.line].join(' > ')}`)).toEqual(['-interface Gi0/0 > shutdown', '-policy-map P > class C > police 8000', '+policy-map P > class C > police 16000']);
    // Same lines, new order: shown in full.
    expect(contextualDiff(parseConfig('line vty 0 4\n login\n password x'), parseConfig('line vty 0 4\n password x\n login'))).toEqual(['line vty 0 4', ' -login', ' -password x', ' +password x', ' +login']);
    const acl = contextualDiff(parseConfig('access-list 1 permit any\naccess-list 2 permit any'), parseConfig('access-list 1 deny any\naccess-list 3 permit any'));
    expect(acl).toEqual(['-access-list 1 permit any', '+access-list 1 deny any', '-access-list 2 permit any', '+access-list 3 permit any']);
    expect(incrementalDiff(parseConfig('access-list 1 permit any'), parseConfig(''))).toEqual(['access-list 1 permit any']);
    void ServerShell;
  });
});
