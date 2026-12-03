import type { LabDefinition } from '../types';

const R1_BASE = `conf t
  int g0/0
  ip address 192.168.1.1 255.255.255.0
  no shut
  int g0/1
  ip address 10.0.12.1 255.255.255.252
  no shut
  exit
  ip route 10.2.2.0 255.255.255.0 10.0.12.2
  enable secret class
  line vty 0 4
  password cisco
  login
  transport input telnet
  end`;

const R2_BASE = `conf t
  int g0/0
  ip address 10.0.12.2 255.255.255.252
  no shut
  int g0/1
  ip address 10.2.2.1 255.255.255.0
  no shut
  exit
  ip route 192.168.1.0 255.255.255.0 10.0.12.1
  end`;

/** PC1 and PC2 on R1's LAN, R2 beyond it with SRV2 on its own LAN. */
function twoRouters(r1: string, r2 = R2_BASE) {
  return {
    devices: [
      { hostname: 'R1', kind: 'router' as const, at: [200, 0] as [number, number], config: r1 },
      { hostname: 'R2', kind: 'router' as const, at: [500, 0] as [number, number], config: r2 },
      { hostname: 'SW1', kind: 'switch' as const, at: [200, 150] as [number, number] },
      { hostname: 'PC1', kind: 'pc' as const, at: [100, 300] as [number, number], ip: '192.168.1.10/24', gateway: '192.168.1.1' },
      { hostname: 'PC2', kind: 'pc' as const, at: [300, 300] as [number, number], ip: '192.168.1.20/24', gateway: '192.168.1.1' },
      { hostname: 'SRV2', kind: 'server' as const, at: [500, 200] as [number, number], ip: '10.2.2.100/24', gateway: '10.2.2.1' },
    ],
    links: [
      ['R1 Gi0/0', 'SW1 Gi0/1'],
      ['PC1 Eth0', 'SW1 Gi0/2'],
      ['PC2 Eth0', 'SW1 Gi0/3'],
      ['R1 Gi0/1', 'R2 Gi0/0'],
      ['R2 Gi0/1', 'SRV2 Eth0'],
    ] as [string, string][],
  };
}

const ADDRESSING = [
  { device: 'R1', interface: 'Gi0/0', address: '192.168.1.1/24', note: 'Telnet password cisco, enable secret class' },
  { device: 'R1', interface: 'Gi0/1', address: '10.0.12.1/30' },
  { device: 'R2', interface: 'Gi0/0', address: '10.0.12.2/30' },
  { device: 'R2', interface: 'Gi0/1', address: '10.2.2.1/24' },
  { device: 'PC1', interface: 'Eth0', address: '192.168.1.10/24', gateway: '192.168.1.1', note: 'Admin' },
  { device: 'PC2', interface: 'Eth0', address: '192.168.1.20/24', gateway: '192.168.1.1' },
  { device: 'SRV2', interface: 'Eth0', address: '10.2.2.100/24', gateway: '10.2.2.1', note: 'Web server' },
];

/** Domain 4.0, blueprint 4.2 (configuration files), with 5.x where the change is an ACL. */
export const archiveLabs: LabDefinition[] = [
  {
    id: 'config-archive',
    title: 'Keep configuration history with the archive',
    domain: '4.0',
    blueprint: ['4.2'],
    kind: 'guided',
    difficulty: 1,
    summary: 'Set up the IOS configuration archive so every save keeps a numbered copy in flash, and log who changed what.',
    briefing: `\`copy running-config startup-config\` keeps one configuration. The **archive** keeps a history: a numbered copy in flash (or on a server) each time you save, so you can see what changed and go back.

1. On R1: \`archive\`, then \`path flash:$h-config\`. \`$h\` becomes the hostname, and IOS adds \`-1\`, \`-2\`, and so on.
2. \`maximum 5\` keeps the five newest copies in flash, and \`write-memory\` makes a copy every time the configuration is saved.
3. Turn on the change logger: \`log config\`, \`logging enable\`, \`hidekeys\` (so passwords are not logged), then \`exit\` twice.
4. \`end\`, \`write memory\`. Make a small change (a \`description\` on Gi0/1), and save again.
5. \`show archive\` lists the copies, newest marked \`<- Most Recent\`. \`show archive config differences flash:R1-config-1 flash:R1-config-2\` shows exactly what changed, and \`show archive log config all\` who typed it.`,
    addressing: ADDRESSING,
    topology: twoRouters(R1_BASE),
    objectives: [
      { text: 'R1 archives to flash, named after the hostname', check: { type: 'archive', device: 'R1', path: 'flash:$h' }, hint: '`archive`, then `path flash:$h-config`.' },
      { text: 'Every save makes an archive copy', check: { type: 'archive', device: 'R1', writeMemory: true }, hint: '`write-memory` under `archive`.' },
      { text: 'The configuration change logger is on', check: { type: 'archive', device: 'R1', logging: true }, hint: '`log config`, then `logging enable`.' },
      { text: 'At least two archive copies exist', check: { type: 'archive', device: 'R1', minFiles: 2 }, hint: 'Save twice (`write memory`), or run `archive config` in privileged EXEC.' },
      {
        text: 'Reading the differences',
        check: {
          type: 'quiz',
          question: '`show archive config differences flash:R1-config-1 flash:R1-config-2` prints `interface GigabitEthernet0/1` and under it `+description To R2`. What does that mean?',
          options: ['The description was removed', 'R1-config-2 has a description line that R1-config-1 did not have', 'The interface was added', 'The two files are the same'],
          answer: 1,
          explain: 'Lines marked + are only in the second file, lines marked - only in the first. The unmarked parent line shows where the changed line lives.',
        },
      },
    ],
    solution: {
      R1: `enable
        class
        conf t
        archive
        path flash:$h-config
        maximum 5
        write-memory
        log config
        logging enable
        hidekeys
        end
        write memory
        conf t
        int g0/1
        description To R2
        end
        write memory
        show archive`,
    },
    debrief: 'The archive turns saves into a history. `show archive` lists the copies, `show archive config differences` compares any two (or one with the running-config), and `configure replace` can make the running-config match any of them. `log config` records each configuration command with the user and line it came from; `notify syslog` also sends them to syslog.',
  },
  {
    id: 'config-replace-rollback',
    title: 'Roll back a bad change with configure replace',
    domain: '4.0',
    blueprint: ['4.2', '5.6'],
    kind: 'troubleshoot',
    difficulty: 2,
    summary: 'Someone changed R1 and broke the LAN. Compare it with the known-good copy in flash, then replace the running configuration with it.',
    briefing: `R1 worked this morning: a copy of that configuration is in flash as **known-good.cfg**. Since then someone has been busy, and now PC1 cannot reach the web server SRV2 (10.2.2.100).

You could hunt for every change by hand. Instead:

1. \`show archive config differences flash:known-good.cfg system:running-config\` lists what changed: lines marked \`+\` were added to the running-config, \`-\` lines were removed from it.
2. Notice that \`copy flash:known-good.cfg running-config\` would not undo the changes: copying into the running-config **merges**, so added lines stay.
3. \`configure replace flash:known-good.cfg\` and answer \`Y\`. IOS works out the \`no\` commands and additions itself and applies them; \`list\` shows them.
4. Check: \`show archive config differences flash:known-good.cfg\` now prints \`!No changes were found\`, and PC1 reaches SRV2.`,
    addressing: ADDRESSING,
    topology: twoRouters(`${R1_BASE}
      copy running-config flash:known-good.cfg
      known-good.cfg
      conf t
      hostname EDGE
      access-list 10 deny 192.168.1.0 0.0.0.255
      access-list 10 permit any
      int g0/1
      ip access-group 10 out
      description test
      exit
      no ip route 10.2.2.0 255.255.255.0 10.0.12.2
      ip route 10.2.2.0 255.255.255.0 192.168.1.250
      end`),
    objectives: [
      { text: 'PC1 reaches the web server again', check: { type: 'connect', from: 'PC1', to: '10.2.2.100', port: 80, expect: 'open' } },
      { text: 'The hostname is back to R1', check: { type: 'hostname', device: 'R1', name: 'R1' } },
      { text: 'The test ACL is gone', check: { type: 'runningConfig', device: 'R1', lacks: 'access-list 10' } },
      { text: 'The wrong static route is gone', check: { type: 'runningConfig', device: 'R1', lacks: '192.168.1.250' }, hint: '`configure replace` removes it with `no ip route ...`: a merge would have kept it.' },
      {
        text: 'Replace or merge',
        check: {
          type: 'quiz',
          question: 'Why is `configure replace flash:known-good.cfg` better here than `copy flash:known-good.cfg running-config`?',
          options: [
            'It is faster',
            'The copy merges the file into the running-config, so lines added since (the ACL, the extra route) would stay; configure replace also removes them',
            'The copy needs a reload',
            'The copy only works from TFTP',
          ],
          answer: 1,
          explain: 'A copy into running-config is like typing the file at the config prompt: it adds and overwrites but never removes. configure replace compares the two and types the `no` commands too, so the result matches the file exactly.',
        },
      },
    ],
    solution: {
      R1: `enable
        class
        show archive config differences flash:known-good.cfg system:running-config
        configure replace flash:known-good.cfg list force`,
    },
    debrief: '`configure replace` turns the running-config into exactly the file you name, in up to five passes, and reports `Rollback Done` (or the lines it could not apply). It works with any file, local or on a server. Combined with the archive, it is the rollback tool for configuration changes.',
  },
  {
    id: 'config-revert-timer',
    title: 'Use a rollback timer for a risky remote change',
    domain: '4.0',
    blueprint: ['4.2', '5.3'],
    kind: 'guided',
    difficulty: 2,
    summary: 'Restrict Telnet to the admin PC with a rollback timer running, test it, then confirm the change.',
    briefing: `You will lock R1's VTY lines down to the admin PC (**192.168.1.10**). A mistake would lock you out. \`reload in\` would help, but it reboots the router. The archive has a gentler safety net:

1. An archive path is needed for the backup: \`archive\`, \`path flash:$h-config\`, \`end\`.
2. \`configure terminal revert timer 5\`. IOS saves the running-config to the archive and drops you into configuration mode. Unless you confirm within 5 minutes, it rolls back to that copy, without a reload.
3. Make the change: \`access-list 5 permit host 192.168.1.10\`, \`line vty 0 4\`, \`access-class 5 in\`, \`end\`.
4. Test: Telnet from PC1 works, from PC2 it is refused.
5. It works, so \`configure confirm\` stops the timer. Then save.

Try the failure too: \`configure terminal revert timer 1\`, change the hostname, and wait. \`configure revert now\` rolls back at once.`,
    addressing: ADDRESSING,
    topology: twoRouters(R1_BASE),
    objectives: [
      { text: 'R1 has an archive path for the backup', check: { type: 'archive', device: 'R1', path: 'flash:' } },
      {
        text: 'PC2 can no longer Telnet to R1',
        check: { type: 'remoteLogin', from: 'PC2', to: '192.168.1.1', protocol: 'telnet', password: 'cisco', expect: 'fail' },
        hint: '`access-list 5 permit host 192.168.1.10`, then `line vty 0 4`, `access-class 5 in`.',
      },
      { text: 'The admin PC still can', check: { type: 'remoteLogin', from: 'PC1', to: '192.168.1.1', protocol: 'telnet', password: 'cisco', expect: 'success' } },
      { text: 'The change is confirmed', check: { type: 'revertPending', device: 'R1', pending: false }, hint: '`configure confirm` in privileged EXEC.' },
      { text: 'The VTY ACL is in the running-config', check: { type: 'runningConfig', device: 'R1', contains: 'access-class 5 in' } },
      { text: 'The change is saved', check: { type: 'startupConfig', device: 'R1', contains: 'access-class 5 in' } },
      {
        text: 'Revert timer or reload in',
        check: {
          type: 'quiz',
          question: 'Compared with `reload in 10`, what does `configure terminal revert timer 10` do if you do not confirm?',
          options: [
            'The same: the router reloads',
            'It rolls the running-config back to the archive copy taken when the timer started, without a reload',
            'It erases the startup-config',
            'It saves the change automatically',
          ],
          answer: 1,
          explain: 'The rollback uses configure replace against the archive copy, so traffic keeps flowing and nothing reboots. It also does not depend on the startup-config being the good version.',
        },
      },
    ],
    solution: {
      R1: `enable
        class
        conf t
        archive
        path flash:$h-config
        end
        configure terminal revert timer 5
        access-list 5 permit host 192.168.1.10
        line vty 0 4
        access-class 5 in
        end
        configure confirm
        write memory`,
    },
    debrief: '`configure terminal revert timer <minutes>` (or `idle <minutes>`, which restarts with every command) needs an archive path. `configure confirm` keeps the change, `configure revert now` rolls back at once, and `configure revert timer <minutes>` changes the deadline. `configure replace <file> time <minutes>` uses the same timer.',
  },
];
