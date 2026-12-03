import type { LabDefinition } from '../types';

const R1_LAN = `conf t
  int g0/0
  ip address 192.168.1.1 255.255.255.0
  no shut
  exit`;

/** Domain 4.0 blueprint 4.2 (configuration files), with 4.1 for device access: reload, NVRAM, ROMMON and vlan.dat. */
export const reloadLabs: LabDefinition[] = [
  {
    id: 'reload-startup-config',
    title: 'Make the configuration survive a reload',
    domain: '4.0',
    blueprint: ['4.2', '1.1'],
    kind: 'guided',
    difficulty: 1,
    summary: 'R1 is configured but nothing is saved. Save it, reload, and check that it comes back by itself.',
    briefing: `R1 routes for the LAN, but its configuration only lives in RAM (the **running-config**). A power cut or a \`reload\` would boot it with an empty configuration.

1. On R1, compare \`show running-config\` with \`show startup-config\` (\`startup-config is not present\`).
2. Save it: \`copy running-config startup-config\` (or \`write memory\`). The startup-config is kept in **NVRAM**.
3. Reload: \`reload\`, then Enter to confirm. If there were unsaved changes, IOS would first ask \`System configuration has been modified. Save? [yes/no]\`.
4. Watch it boot, press Enter, and check that PC1 can still ping its gateway. \`show version\` shows the uptime, the reload reason and the configuration register.`,
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.1.1/24' },
      { device: 'PC1', interface: 'Eth0', address: '192.168.1.10/24', gateway: '192.168.1.1' },
    ],
    topology: {
      devices: [
        { hostname: 'R1', kind: 'router', at: [250, 0], config: R1_LAN },
        { hostname: 'SW1', kind: 'switch', at: [250, 150] },
        { hostname: 'PC1', kind: 'pc', at: [250, 300], ip: '192.168.1.10/24', gateway: '192.168.1.1' },
      ],
      links: [
        ['R1 Gi0/0', 'SW1 Gi0/1'],
        ['PC1 Eth0', 'SW1 Gi0/2'],
      ],
    },
    objectives: [
      {
        text: "R1's configuration is saved to NVRAM",
        check: { type: 'startupConfig', device: 'R1', contains: 'ip address 192.168.1.1 255.255.255.0' },
        hint: '`copy running-config startup-config` from privileged EXEC (`enable` first).',
      },
      {
        text: 'R1 has been reloaded and booted from its startup-config',
        check: { type: 'reloaded', device: 'R1', withConfig: true },
        hint: '`reload` from privileged EXEC, then Enter at `Proceed with reload? [confirm]`.',
      },
      { text: 'PC1 reaches R1 after the reload', check: { type: 'ping', from: 'PC1', to: '192.168.1.1', expect: 'success' } },
      {
        text: 'Where configs live',
        check: {
          type: 'quiz',
          question: 'Where are the running-config and the startup-config stored?',
          options: ['Both in flash', 'Running-config in RAM (lost at power-off), startup-config in NVRAM (kept)', 'Running-config in NVRAM, startup-config in RAM', 'Both in ROM'],
          answer: 1,
          explain: 'The running-config is the live configuration in RAM, so it disappears with the power. At boot, IOS loads the startup-config from NVRAM into RAM, and it becomes the running-config. The IOS image itself is in flash.',
        },
      },
      {
        text: 'Copy direction',
        check: {
          type: 'quiz',
          question: 'You run `copy startup-config running-config` on a router with changes you have not saved. What happens?',
          options: [
            'The running-config is replaced by the saved one',
            'The saved lines are merged into the running-config: commands in both are overwritten, commands only in the running-config stay',
            'The startup-config is erased',
            'Nothing until the next reload',
          ],
          answer: 1,
          explain: 'Copying into running-config merges, like typing the file at the configuration prompt. To really go back to the saved configuration, reload without saving (or use `configure replace`).',
        },
      },
    ],
    solution: {
      R1: `enable
        copy running-config startup-config

        reload

        enable
        show version`,
    },
    debrief: 'IOS boots in a fixed order: POST and the bootstrap in ROM, then the IOS image from flash (or the one named by `boot system`), then the startup-config from NVRAM, unless the configuration register says to ignore it. Anything not saved with `copy running-config startup-config` is lost at the next reload, and `reload` warns you when there are unsaved changes.',
  },
  {
    id: 'factory-reset-switch',
    title: 'Reset a used switch to factory defaults',
    domain: '4.0',
    blueprint: ['4.2', '2.1'],
    kind: 'guided',
    difficulty: 2,
    summary: 'A switch from another site still has its old configuration and VLANs. Erase the startup-config and vlan.dat, then reload.',
    briefing: `SW1 came from another office. Its saved configuration names it **OLD-SW**, and it still has the old office's VLANs. Wipe it back to factory defaults before it is reused:

1. Look first: \`show running-config\`, \`show vlan brief\` and \`dir flash:\`. The VLANs are not in the configuration file: a switch keeps them in **vlan.dat** in flash.
2. \`erase startup-config\` (or \`write erase\`) and confirm. This empties NVRAM.
3. \`delete flash:vlan.dat\` and confirm. Without this step the VLANs come back after the reload.
4. \`reload\`. Answer **no** if it asks to save: saving now would undo step 2.
5. After the boot, answer **no** to the initial configuration dialog. The switch is now named **Switch** and only has the default VLANs.`,
    addressing: [{ device: 'SW1', interface: 'VLAN 1', address: '10.9.9.2/24', note: 'Old site, removed by the reset' }],
    topology: {
      devices: [
        {
          hostname: 'SW1',
          kind: 'switch',
          at: [250, 100],
          config: `conf t
            hostname OLD-SW
            vlan 10
            name SALES
            vlan 20
            name VOICE
            exit
            int vlan 1
            ip address 10.9.9.2 255.255.255.0
            exit
            int g0/1
            switchport access vlan 10
            end
            write memory`,
        },
        { hostname: 'PC1', kind: 'pc', at: [250, 280], ip: '10.9.9.10/24' },
      ],
      links: [['PC1 Eth0', 'SW1 Gi0/1']],
    },
    objectives: [
      { text: 'NVRAM is erased', check: { type: 'startupConfig', device: 'SW1', absent: true }, hint: '`erase startup-config`, then Enter to confirm.' },
      { text: 'SW1 has been reloaded', check: { type: 'reloaded', device: 'SW1' }, hint: 'Answer no to "Save?": saving would write the old configuration back to NVRAM.' },
      { text: 'The switch has its default name', check: { type: 'hostname', device: 'SW1', name: 'Switch' } },
      { text: 'VLAN 10 is gone', check: { type: 'vlan', device: 'SW1', id: 10, absent: true }, hint: 'If the VLANs came back, vlan.dat was still in flash when the switch booted: `delete flash:vlan.dat` and reload again.' },
      { text: 'VLAN 20 is gone', check: { type: 'vlan', device: 'SW1', id: 20, absent: true } },
      {
        text: 'vlan.dat',
        check: {
          type: 'quiz',
          question: 'You erase the startup-config of a switch and reload it, but VLANs 10 and 20 are still there. Why?',
          options: [
            'erase startup-config does not work on switches',
            'VLANs 1 to 1005 are stored in vlan.dat in flash, not in the startup-config, so they survive until vlan.dat is deleted',
            'The switch learned them from a neighbor with CDP',
            'VLANs are stored in ROM',
          ],
          answer: 1,
          explain: 'In VTP server and client mode, the normal-range VLANs live in flash:vlan.dat. A full reset is erase startup-config, delete flash:vlan.dat, reload.',
        },
      },
    ],
    solution: {
      SW1: `enable
        erase startup-config

        delete flash:vlan.dat


        reload

        no`,
    },
    debrief: 'The startup-config (NVRAM) and the VLAN database (flash:vlan.dat) are separate files, so resetting a switch takes both `erase startup-config` and `delete flash:vlan.dat` before the reload. With an empty NVRAM, IOS offers the initial configuration dialog (setup mode) at boot; answering no drops you at the `Switch>` prompt.',
  },
  {
    id: 'password-recovery',
    title: 'Recover a router with a lost enable secret',
    domain: '4.0',
    blueprint: ['4.2', '4.1'],
    kind: 'guided',
    difficulty: 3,
    summary: 'Nobody knows R1\'s enable secret. Use ROMMON and the configuration register 0x2142 to get in without losing the configuration.',
    briefing: `Nobody knows R1's enable secret. You are on the console, and R1 has just been power-cycled with **Break** pressed during boot, so it is waiting at the \`rommon 1 >\` prompt. (After any reload you can press **Ctrl+Break** in the first minute to get here yourself.)

1. \`confreg 0x2142\`: bit 6 (0x0040) tells the router to **ignore the startup-config** at the next boot. Then \`reset\`.
2. It boots blank: answer **no** to the configuration dialog, press Enter, and \`enable\` needs no password now.
3. \`copy startup-config running-config\`: the old configuration comes back, with the old secret, but you are already in privileged mode.
4. Set a new secret: \`enable secret Rec0vered!\`. Interfaces come up **shut down** after a copy into running-config: \`no shutdown\` on Gi0/0.
5. \`config-register 0x2102\` so the next boot reads NVRAM again, then \`copy running-config startup-config\`.

Leave out step 5 and the router boots blank every time.`,
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.1.1/24' },
      { device: 'PC1', interface: 'Eth0', address: '192.168.1.10/24', gateway: '192.168.1.1' },
    ],
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [250, 0],
          rommon: true,
          config: `${R1_LAN}
            enable secret Forg0tten#2019
            interface loopback 0
            description Router ID and management
            ip address 10.255.0.1 255.255.255.255
            end
            write memory`,
        },
        { hostname: 'SW1', kind: 'switch', at: [250, 150] },
        { hostname: 'PC1', kind: 'pc', at: [250, 300], ip: '192.168.1.10/24', gateway: '192.168.1.1' },
      ],
      links: [
        ['R1 Gi0/0', 'SW1 Gi0/1'],
        ['PC1 Eth0', 'SW1 Gi0/2'],
      ],
    },
    objectives: [
      {
        text: 'The enable secret is Rec0vered!',
        check: { type: 'enableSecretIs', device: 'R1', password: 'Rec0vered!' },
        hint: 'From ROMMON: `confreg 0x2142`, `reset`, answer no, then `enable`, `copy startup-config running-config`, `configure terminal`, `enable secret Rec0vered!`.',
      },
      {
        text: 'The next boot reads NVRAM again (0x2102)',
        check: { type: 'configRegister', device: 'R1', value: 0x2102 },
        hint: '`config-register 0x2102` in global configuration mode. `show version` shows the register now and at the next reload.',
      },
      { text: 'The recovered configuration is saved', check: { type: 'startupConfig', device: 'R1', contains: 'interface Loopback0' }, hint: 'Copy the old configuration in before you save, or you save a blank router.' },
      { text: 'Gi0/0 is up again', check: { type: 'interfaceUp', device: 'R1', interface: 'Gi0/0' }, hint: '`interface g0/0`, `no shutdown`: a copy into running-config does not bring interfaces up.' },
      { text: 'PC1 reaches R1', check: { type: 'ping', from: 'PC1', to: '192.168.1.1', expect: 'success' } },
      {
        text: 'Register values',
        check: {
          type: 'quiz',
          question: 'What does the configuration register 0x2142 do that 0x2102 does not?',
          options: [
            'Boots from ROMMON every time',
            'Ignores the startup-config in NVRAM at boot, so the router starts with an empty configuration and no passwords',
            'Erases NVRAM',
            'Sets the console speed to 19200 baud',
          ],
          answer: 1,
          explain: '0x2102 is the normal value: boot IOS from flash and load the startup-config. 0x2142 sets bit 6 (0x0040), which skips NVRAM. The startup-config is still there, which is why you copy it back before saving.',
        },
      },
      {
        text: 'Physical security',
        check: {
          type: 'quiz',
          question: 'Why is password recovery a reason to lock network devices away?',
          options: [
            'It only works from a Telnet session',
            'Anyone with console access and the power switch can take full control of the device',
            'It erases the IOS image',
            'It needs a TFTP server',
          ],
          answer: 1,
          explain: 'Password recovery needs the console and a power cycle, nothing else. Physical access control (locked racks and rooms) is part of device security. `no service password-recovery` can disable it, at the price of erasing the configuration when it is used.',
        },
      },
    ],
    solution: {
      R1: `confreg 0x2142
        reset
        no

        enable
        copy startup-config running-config

        configure terminal
        enable secret Rec0vered!
        interface g0/0
        no shutdown
        exit
        config-register 0x2102
        end
        copy running-config startup-config
        `,
    },
    debrief: 'Password recovery: break into ROMMON during boot, `confreg 0x2142` to skip NVRAM, `reset`, enter privileged mode with no password, `copy startup-config running-config`, set new passwords, `no shutdown` the interfaces, `config-register 0x2102`, and save. The old configuration is never lost, only bypassed for one boot.',
  },
  {
    id: 'reload-safety-net',
    title: 'Use reload in as a safety net',
    domain: '4.0',
    blueprint: ['4.2', '4.1'],
    kind: 'guided',
    difficulty: 2,
    summary: 'Schedule a reload before a risky ACL change, so a mistake that locks you out undoes itself. Then cancel it and save.',
    briefing: `You will add an ACL on R1 that only lets the admin PC (**192.168.1.10**) Telnet to R1. If you get it wrong while working remotely, you lock yourself out. The classic safety net:

1. Make sure the current, working configuration is saved (it is).
2. \`reload in 10\`: if you lose access, R1 reboots in 10 minutes with the saved configuration. \`show reload\` shows the countdown.
3. Make the change: a standard ACL **ADMIN** permitting 192.168.1.10, applied to the VTY lines with \`access-class ADMIN in\`.
4. Test it: Telnet from PC1 (admin) works, from PC2 it is refused.
5. It works, so \`reload cancel\` and \`copy running-config startup-config\`.

If you forget the cancel, the reload throws your new ACL away. Try it: \`reload in 1\`, change something, and wait a minute.`,
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.1.1/24', note: 'Telnet password cisco' },
      { device: 'PC1', interface: 'Eth0', address: '192.168.1.10/24', gateway: '192.168.1.1', note: 'Admin' },
      { device: 'PC2', interface: 'Eth0', address: '192.168.1.20/24', gateway: '192.168.1.1' },
    ],
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [250, 0],
          config: `${R1_LAN}
            enable secret class
            line vty 0 4
            password cisco
            login
            transport input telnet
            end
            write memory`,
        },
        { hostname: 'SW1', kind: 'switch', at: [250, 150] },
        { hostname: 'PC1', kind: 'pc', at: [100, 300], ip: '192.168.1.10/24', gateway: '192.168.1.1' },
        { hostname: 'PC2', kind: 'pc', at: [400, 300], ip: '192.168.1.20/24', gateway: '192.168.1.1' },
      ],
      links: [
        ['R1 Gi0/0', 'SW1 Gi0/1'],
        ['PC1 Eth0', 'SW1 Gi0/2'],
        ['PC2 Eth0', 'SW1 Gi0/3'],
      ],
    },
    objectives: [
      {
        text: 'PC2 can no longer Telnet to R1',
        check: { type: 'remoteLogin', from: 'PC2', to: '192.168.1.1', protocol: 'telnet', password: 'cisco', expect: 'fail' },
        hint: '`ip access-list standard ADMIN`, `permit host 192.168.1.10`, then `line vty 0 4`, `access-class ADMIN in`.',
      },
      { text: 'The admin PC still can', check: { type: 'remoteLogin', from: 'PC1', to: '192.168.1.1', protocol: 'telnet', password: 'cisco', expect: 'success' } },
      { text: 'The scheduled reload is cancelled', check: { type: 'reloadScheduled', device: 'R1', scheduled: false }, hint: '`reload cancel` in privileged EXEC.' },
      { text: 'The ACL is saved', check: { type: 'startupConfig', device: 'R1', contains: 'access-class ADMIN in' } },
      {
        text: 'Why it works',
        check: {
          type: 'quiz',
          question: 'You run `reload in 10`, apply an ACL that blocks your own Telnet session, and lose access. What happens next?',
          options: [
            'Nothing: you must drive to the site',
            'After 10 minutes R1 reloads and boots from the startup-config, which does not have the ACL, so you can log in again',
            'R1 removes the ACL but keeps running',
            'R1 reloads and keeps the ACL',
          ],
          answer: 1,
          explain: 'The scheduled reload restores the last saved configuration, which is why you must not save until the change is proven, and why you must `reload cancel` once it is.',
        },
      },
    ],
    solution: {
      R1: `enable
        class
        reload in 10

        conf t
        ip access-list standard ADMIN
        permit host 192.168.1.10
        exit
        line vty 0 4
        access-class ADMIN in
        end
        reload cancel
        copy running-config startup-config

        show reload`,
    },
    debrief: '`reload in <minutes>` (or `reload at <hh:mm>`) is a cheap rollback for remote changes: if a mistake cuts you off, the device restarts with the saved configuration. `show reload` displays the pending reload and `reload cancel` stops it. Never save before you have tested the change.',
  },
];
