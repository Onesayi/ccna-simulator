import type { Pbq } from '../types';

/** Domain 4.0: Network Services and Security. Every question is original. */
export const securityPbqs: Pbq[] = [
  {
    id: 'nat-static-pat',
    type: 'lab',
    title: 'Publish a web server and share one address',
    domain: '4.0',
    objective: '4.3',
    prompt: `The office uses 192.168.1.0/24 behind R1. Configure NAT on **R1**:

- Gi0/0 is inside, Gi0/1 is outside
- **Static NAT**: the web server WEB (192.168.1.80) is always reachable from the internet as **203.0.113.3**
- **PAT**: every other inside host (use standard ACL 1 for 192.168.1.0/24) shares the address of Gi0/1

Test from PC1 with \`ping 8.8.8.8\`, and from REMOTE with \`ping 203.0.113.3\`.`,
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.1.1/24', note: 'inside' },
      { device: 'R1', interface: 'Gi0/1', address: '203.0.113.1/29', note: 'outside' },
      { device: 'ISP', interface: 'Gi0/1', address: '203.0.113.6/29' },
      { device: 'ISP', interface: 'Lo0', address: '8.8.8.8/32' },
      { device: 'ISP', interface: 'Gi0/0', address: '198.51.100.1/24' },
      { device: 'REMOTE', interface: 'Eth0', address: '198.51.100.10/24', gateway: '198.51.100.1' },
      { device: 'WEB', interface: 'Eth0', address: '192.168.1.80/24', gateway: '192.168.1.1', note: 'public 203.0.113.3' },
      { device: 'PC1', interface: 'Eth0', address: '192.168.1.10/24', gateway: '192.168.1.1' },
    ],
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [250, 0],
          config: `conf t
            int g0/0
            ip address 192.168.1.1 255.255.255.0
            no shut
            int g0/1
            ip address 203.0.113.1 255.255.255.248
            no shut
            exit
            ip route 0.0.0.0 0.0.0.0 203.0.113.6`,
        },
        {
          hostname: 'ISP',
          kind: 'router',
          at: [550, 0],
          config: `conf t
            int g0/1
            ip address 203.0.113.6 255.255.255.248
            no shut
            int g0/0
            ip address 198.51.100.1 255.255.255.0
            no shut
            int lo0
            ip address 8.8.8.8 255.255.255.255`,
        },
        { hostname: 'REMOTE', kind: 'pc', at: [550, 200], ip: '198.51.100.10/24', gateway: '198.51.100.1' },
        { hostname: 'SW1', kind: 'switch', at: [250, 150] },
        { hostname: 'PC1', kind: 'pc', at: [100, 300], ip: '192.168.1.10/24', gateway: '192.168.1.1' },
        { hostname: 'WEB', kind: 'pc', at: [400, 300], ip: '192.168.1.80/24', gateway: '192.168.1.1' },
      ],
      links: [
        ['R1 Gi0/1', 'ISP Gi0/1'],
        ['REMOTE Eth0', 'ISP Gi0/0'],
        ['R1 Gi0/0', 'SW1 Gi0/8'],
        ['PC1 Eth0', 'SW1 Gi0/1'],
        ['WEB Eth0', 'SW1 Gi0/2'],
      ],
    },
    tasks: [
      { text: 'Gi0/0 is NAT inside', check: { type: 'natInterface', device: 'R1', interface: 'Gi0/0', side: 'inside' }, hint: '`interface g0/0`, `ip nat inside`.' },
      { text: 'Gi0/1 is NAT outside', check: { type: 'natInterface', device: 'R1', interface: 'Gi0/1', side: 'outside' } },
      { text: 'WEB is statically translated to 203.0.113.3', check: { type: 'natStatic', device: 'R1', local: '192.168.1.80', global: '203.0.113.3' }, hint: '`ip nat inside source static 192.168.1.80 203.0.113.3`.' },
      { text: 'The LAN is overloaded onto Gi0/1', check: { type: 'natOverload', device: 'R1' }, hint: '`access-list 1 permit 192.168.1.0 0.0.0.255`, then `ip nat inside source list 1 interface g0/1 overload`.' },
      { text: 'PC1 reaches 8.8.8.8', check: { type: 'ping', from: 'PC1', to: '8.8.8.8', expect: 'success' } },
      { text: 'REMOTE reaches WEB at 203.0.113.3', check: { type: 'ping', from: 'REMOTE', to: '203.0.113.3', expect: 'success' } },
    ],
    questions: [
      {
        label: 'In the static entry, what is 203.0.113.3 called?',
        options: ['Inside local', 'Inside global', 'Outside local', 'Outside global'],
        answer: 1,
        why: 'Inside global: the public address that represents an inside host. 192.168.1.80 is its inside local address.',
      },
    ],
    solution: {
      R1: `enable
        conf t
        int g0/0
        ip nat inside
        int g0/1
        ip nat outside
        exit
        ip nat inside source static 192.168.1.80 203.0.113.3
        access-list 1 permit 192.168.1.0 0.0.0.255
        ip nat inside source list 1 interface g0/1 overload
        end`,
    },
    explain: 'Static NAT is one-to-one and works in both directions, so outside hosts can start connections. PAT is many-to-one and tells flows apart by port; outside hosts cannot reach inside hosts through it unsolicited. `show ip nat translations` shows both.',
    labs: ['nat-pat', 'nat-static'],
  },
  {
    id: 'acl-guest-https',
    type: 'lab',
    title: 'Let guests reach only HTTPS',
    domain: '4.0',
    objective: '4.6',
    prompt: `Security policy for the guest LAN (192.168.20.0/24): guests may open **HTTPS** to the server 192.168.30.100 and **nothing else** inside the network. Staff are not restricted.

Write a **named extended ACL** called \`GUEST-IN\` on R1 and apply it where it filters guest traffic as close to the source as possible. Test from GUEST with \`curl https://192.168.30.100\` and \`curl http://192.168.30.100\`.`,
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.10.1/24', note: 'staff' },
      { device: 'R1', interface: 'Gi0/1', address: '192.168.20.1/24', note: 'guests' },
      { device: 'R1', interface: 'Gi0/2', address: '192.168.30.1/24', note: 'servers' },
      { device: 'STAFF', interface: 'Eth0', address: '192.168.10.10/24', gateway: '192.168.10.1' },
      { device: 'GUEST', interface: 'Eth0', address: '192.168.20.10/24', gateway: '192.168.20.1' },
      { device: 'SRV', interface: 'Eth0', address: '192.168.30.100/24', gateway: '192.168.30.1', note: 'web server (80, 443)' },
    ],
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [300, 0],
          config: `conf t
            int g0/0
            ip address 192.168.10.1 255.255.255.0
            no shut
            int g0/1
            ip address 192.168.20.1 255.255.255.0
            no shut
            int g0/2
            ip address 192.168.30.1 255.255.255.0
            no shut`,
        },
        { hostname: 'STAFF', kind: 'pc', at: [50, 200], ip: '192.168.10.10/24', gateway: '192.168.10.1' },
        { hostname: 'GUEST', kind: 'pc', at: [300, 220], ip: '192.168.20.10/24', gateway: '192.168.20.1' },
        { hostname: 'SRV', kind: 'pc', at: [550, 200], ip: '192.168.30.100/24', gateway: '192.168.30.1' },
      ],
      links: [
        ['STAFF Eth0', 'R1 Gi0/0'],
        ['GUEST Eth0', 'R1 Gi0/1'],
        ['SRV Eth0', 'R1 Gi0/2'],
      ],
    },
    tasks: [
      { text: 'GUEST-IN filters traffic entering Gi0/1', check: { type: 'accessGroup', device: 'R1', interface: 'Gi0/1', direction: 'in', acl: 'GUEST-IN' }, hint: '`ip access-list extended GUEST-IN`, the entries, then `ip access-group GUEST-IN in` on Gi0/1.' },
      { text: 'GUEST can open HTTPS on SRV', check: { type: 'connect', from: 'GUEST', to: '192.168.30.100', port: 443, expect: 'open' }, hint: '`permit tcp 192.168.20.0 0.0.0.255 host 192.168.30.100 eq 443`.' },
      { text: 'GUEST cannot open HTTP on SRV', check: { type: 'connect', from: 'GUEST', to: '192.168.30.100', port: 80, expect: 'blocked' } },
      { text: 'GUEST cannot ping SRV', check: { type: 'ping', from: 'GUEST', to: '192.168.30.100', expect: 'fail' } },
      { text: 'GUEST cannot reach STAFF', check: { type: 'ping', from: 'GUEST', to: '192.168.10.10', expect: 'fail' } },
      { text: 'STAFF can still open HTTP on SRV', check: { type: 'connect', from: 'STAFF', to: '192.168.30.100', port: 80, expect: 'open' } },
    ],
    questions: [
      {
        label: 'Why does one permit line block everything else?',
        options: ['Extended ACLs deny by protocol', 'Every ACL ends with an implicit deny any', 'Named ACLs block by default only outbound', 'Because the ACL is applied inbound'],
        answer: 1,
        why: 'Anything not permitted falls through to the invisible `deny ip any any` at the end.',
      },
    ],
    solution: {
      R1: `enable
        conf t
        ip access-list extended GUEST-IN
        permit tcp 192.168.20.0 0.0.0.255 host 192.168.30.100 eq 443
        exit
        int g0/1
        ip access-group GUEST-IN in
        end`,
    },
    explain: 'Extended ACLs go close to the source because they match source, destination and port precisely. One ACL per interface, per direction, per protocol. `show access-lists` counts the matches on each line.',
    labs: ['acl-extended', 'acl-troubleshoot'],
  },
  {
    id: 'ssh-router',
    type: 'lab',
    title: 'Harden remote access to a router',
    domain: '4.0',
    objective: '4.1',
    prompt: `R1 can only be managed from the console. Set it up for secure remote management from NOC:

- Enable secret **Str0ngEnable**
- Local user **netops**, privilege **15**, secret **N3tOps!**
- Domain name **branch.lab**, a **2048**-bit RSA key, SSH **version 2**
- VTY lines 0 to 4: local logins and **SSH only**

Then from NOC: \`ssh -l netops 10.99.0.1\`.`,
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '10.99.0.1/24', note: 'management' },
      { device: 'NOC', interface: 'Eth0', address: '10.99.0.50/24', gateway: '10.99.0.1' },
    ],
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [300, 0],
          config: `conf t
            int g0/0
            ip address 10.99.0.1 255.255.255.0
            no shut`,
        },
        { hostname: 'NOC', kind: 'pc', at: [300, 200], ip: '10.99.0.50/24', gateway: '10.99.0.1' },
      ],
      links: [['NOC Eth0', 'R1 Gi0/0']],
    },
    tasks: [
      { text: 'R1 has an enable secret', check: { type: 'enableSecret', device: 'R1' }, hint: '`enable secret Str0ngEnable`.' },
      { text: 'Local user netops at privilege 15 with a secret', check: { type: 'localUser', device: 'R1', username: 'netops', privilege: 15, secret: true }, hint: '`username netops privilege 15 secret N3tOps!`.' },
      { text: 'SSH version 2 with a 2048-bit key', check: { type: 'sshServer', device: 'R1', version: 2, modulus: 2048 }, hint: '`ip domain-name branch.lab`, `crypto key generate rsa modulus 2048`, `ip ssh version 2`.' },
      { text: 'VTY lines use local logins and SSH only', check: { type: 'vtyAccess', device: 'R1', transport: ['ssh'], login: 'local' }, hint: '`line vty 0 4`, `login local`, `transport input ssh`.' },
      { text: 'NOC logs in over SSH as netops', check: { type: 'remoteLogin', from: 'NOC', to: '10.99.0.1', protocol: 'ssh', username: 'netops', password: 'N3tOps!', expect: 'success' } },
      { text: 'Telnet is refused', check: { type: 'connect', from: 'NOC', to: '10.99.0.1', port: 23, expect: 'blocked' } },
    ],
    questions: [
      {
        label: 'Why does `crypto key generate rsa` need a domain name first?',
        options: ['The key is named after the hostname and domain name', 'SSH resolves the client by DNS', 'The domain name is the SSH password', 'It does not; it is optional'],
        answer: 0,
        why: 'The key pair is labelled hostname.domain, so IOS refuses to generate it while the hostname is the default or no domain is set.',
      },
    ],
    solution: {
      R1: `enable
        conf t
        enable secret Str0ngEnable
        username netops privilege 15 secret N3tOps!
        ip domain-name branch.lab
        crypto key generate rsa modulus 2048
        ip ssh version 2
        line vty 0 4
        login local
        transport input ssh
        end`,
    },
    explain: 'Telnet sends everything, passwords included, in clear text. `secret` stores a one-way hash; `password` with `service password-encryption` is only the reversible type 7.',
    labs: ['ssh-remote-access', 'aaa-tacacs'],
  },
  {
    id: 'l2-attacks',
    type: 'match',
    title: 'Match Layer 2 attacks to defenses',
    domain: '4.0',
    objective: '4.7',
    prompt: 'Match each attack or problem to the switch feature that best stops it. (A feature can be used more than once, and some are not used.)',
    poolLabel: 'Switch features',
    reuse: true,
    tokens: ['Port security', 'DHCP snooping', 'Dynamic ARP inspection', 'Storm control', 'RA guard', 'BPDU guard', 'Private VLANs', '802.1Q native VLAN 1'],
    slots: [
      { label: 'An attacker floods the switch with frames from thousands of fake MAC addresses', answer: 'Port security', why: 'A maximum MAC count per port stops CAM table overflow.' },
      { label: 'A user plugs in a home router that starts handing out addresses', answer: 'DHCP snooping', why: 'Untrusted ports may not send DHCP offers.' },
      { label: 'A host sends gratuitous ARPs claiming to be the default gateway', answer: 'Dynamic ARP inspection', why: 'DAI checks ARP against the snooping binding table.' },
      { label: 'A looped cable at a desk causes a broadcast flood', answer: 'Storm control', why: 'Drops (or shuts the port on) broadcast traffic above a threshold.' },
      { label: 'A laptop advertises itself as the IPv6 router for the VLAN', answer: 'RA guard' },
      { label: 'Someone connects a switch to an access port and tries to become root bridge', answer: 'BPDU guard' },
      { label: 'A device on a conference-room port is swapped for an unknown laptop', answer: 'Port security', why: 'Sticky or static secure MACs only allow the known device.' },
    ],
    explain: 'DHCP snooping builds the binding table that DAI and IP Source Guard rely on. Mark only ports toward real DHCP servers and other switches as trusted.',
    labs: ['port-security', 'dhcp-snooping', 'dynamic-arp-inspection', 'storm-control', 'ra-guard'],
  },
  {
    id: 'dns-records',
    type: 'match',
    title: 'DNS record types',
    domain: '4.0',
    objective: '4.4',
    prompt: 'Match each need to the DNS record type that meets it. (Not every type is used.)',
    poolLabel: 'Record types',
    tokens: ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'PTR', 'SOA', 'TXT', 'SRV'],
    slots: [
      { label: 'Map www.branch.lab to 192.0.2.80', answer: 'A' },
      { label: 'Map www.branch.lab to 2001:db8::80', answer: 'AAAA' },
      { label: 'Make intranet.branch.lab an alias of www.branch.lab', answer: 'CNAME' },
      { label: 'Tell other domains where to deliver email for branch.lab', answer: 'MX' },
      { label: 'Delegate the zone to its authoritative name servers', answer: 'NS' },
      { label: 'Find the name for 192.0.2.80 (reverse lookup)', answer: 'PTR', why: 'In 80.2.0.192.in-addr.arpa.' },
    ],
    explain: 'A CNAME cannot share its name with other records, so the zone apex cannot be a CNAME. MX records name a host (which needs its own A or AAAA), never an IP address.',
    labs: ['dns-records', 'dns-troubleshoot'],
  },
  {
    id: 'acl-wildcards',
    type: 'fill',
    title: 'Write the wildcard masks',
    domain: '4.0',
    objective: '4.6',
    prompt: 'Give the address and wildcard mask an ACL entry needs to match each set of addresses.',
    columns: ['Address', 'Wildcard mask'],
    rowHeading: 'Match',
    rows: [
      { label: 'Every host in 192.168.10.0/24', blanks: [{ kind: 'ip', answer: '192.168.10.0' }, { kind: 'ip', answer: '0.0.0.255' }] },
      { label: 'Only the host 10.1.1.5', blanks: [{ kind: 'ip', answer: '10.1.1.5' }, { kind: 'ip', answer: '0.0.0.0', why: 'Or the keyword `host 10.1.1.5`.' }] },
      { label: 'All of 172.16.32.0/20', blanks: [{ kind: 'ip', answer: '172.16.32.0' }, { kind: 'ip', answer: '0.0.15.255', why: 'Invert the mask 255.255.240.0.' }] },
      { label: 'The hosts 192.168.1.64 to 192.168.1.127', blanks: [{ kind: 'ip', answer: '192.168.1.64' }, { kind: 'ip', answer: '0.0.0.63', why: 'That is 192.168.1.64/26.' }] },
      { label: 'Every address at all', blanks: [{ kind: 'ip', answer: '0.0.0.0' }, { kind: 'ip', answer: '255.255.255.255', why: 'Or the keyword `any`.' }] },
    ],
    explain: 'A wildcard mask is the subnet mask inverted: 255.255.255.255 minus the mask. A 0 bit must match, a 1 bit is ignored. OSPF network statements use the same notation.',
    labs: ['acl-standard', 'acl-extended'],
  },
];
