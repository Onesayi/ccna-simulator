import type { Pbq } from '../types';

/** Domain 1.0: Network Infrastructure and Connectivity. Every question is original. */
export const infrastructurePbqs: Pbq[] = [
  {
    id: 'subnet-table',
    type: 'fill',
    title: 'Subnet four host addresses',
    domain: '1.0',
    objective: '1.3',
    prompt: 'For each host address, work out its subnet. Type the **network** address, the **first** and **last** usable host, and the **broadcast** address.',
    columns: ['Network', 'First host', 'Last host', 'Broadcast'],
    rowHeading: 'Host address',
    rows: [
      {
        label: '172.16.45.130/27',
        blanks: [
          { kind: 'ip', answer: '172.16.45.128', why: '/27 is a block of 32 in the last octet: 128 to 159.' },
          { kind: 'ip', answer: '172.16.45.129' },
          { kind: 'ip', answer: '172.16.45.158' },
          { kind: 'ip', answer: '172.16.45.159' },
        ],
      },
      {
        label: '10.1.77.200/21',
        blanks: [
          { kind: 'ip', answer: '10.1.72.0', why: '/21 is a block of 8 in the third octet: 72 to 79.' },
          { kind: 'ip', answer: '10.1.72.1' },
          { kind: 'ip', answer: '10.1.79.254' },
          { kind: 'ip', answer: '10.1.79.255' },
        ],
      },
      {
        label: '192.168.10.93/30',
        blanks: [
          { kind: 'ip', answer: '192.168.10.92', why: '/30 is a block of 4: 92 to 95, with two usable hosts.' },
          { kind: 'ip', answer: '192.168.10.93' },
          { kind: 'ip', answer: '192.168.10.94' },
          { kind: 'ip', answer: '192.168.10.95' },
        ],
      },
      {
        label: '172.20.130.17/18',
        blanks: [
          { kind: 'ip', answer: '172.20.128.0', why: '/18 is a block of 64 in the third octet: 128 to 191.' },
          { kind: 'ip', answer: '172.20.128.1' },
          { kind: 'ip', answer: '172.20.191.254' },
          { kind: 'ip', answer: '172.20.191.255' },
        ],
      },
    ],
    explain:
      'Find the "interesting" octet (where the mask is neither 255 nor 0), the block size (256 minus the mask value in that octet), and the multiple of the block size at or below the host. The broadcast is one less than the next block; the usable hosts sit between.',
    labs: ['subnetting-hosts'],
  },
  {
    id: 'vlsm-plan',
    type: 'fill',
    title: 'Plan a VLSM addressing scheme',
    domain: '1.0',
    objective: '1.3',
    prompt:
      'Split **192.168.50.0/24** between four networks with as little waste as possible. Allocate the **largest network first**, each starting straight after the previous one. Give each network address, its mask (dotted or `/n`) and the gateway, which is the **first** usable address.',
    columns: ['Network address', 'Mask', 'Gateway'],
    rowHeading: 'Network (hosts needed)',
    rows: [
      {
        label: 'SALES (100 hosts)',
        blanks: [
          { kind: 'ip', answer: '192.168.50.0' },
          { kind: 'mask', answer: '/25', why: '100 hosts need 7 host bits: 2^7 - 2 = 126.' },
          { kind: 'ip', answer: '192.168.50.1' },
        ],
      },
      {
        label: 'ENG (50 hosts)',
        blanks: [
          { kind: 'ip', answer: '192.168.50.128', why: 'The /25 used .0 to .127, so the next block starts at .128.' },
          { kind: 'mask', answer: '/26', why: '50 hosts need 6 host bits: 62 usable.' },
          { kind: 'ip', answer: '192.168.50.129' },
        ],
      },
      {
        label: 'HR (20 hosts)',
        blanks: [
          { kind: 'ip', answer: '192.168.50.192' },
          { kind: 'mask', answer: '/27', why: '20 hosts need 5 host bits: 30 usable. A /28 only holds 14.' },
          { kind: 'ip', answer: '192.168.50.193' },
        ],
      },
      {
        label: 'WAN link (2 hosts)',
        blanks: [
          { kind: 'ip', answer: '192.168.50.224' },
          { kind: 'mask', answer: '/30', why: 'A point-to-point link needs two addresses: /30 (or /31 on routers that support it).' },
          { kind: 'ip', answer: '192.168.50.225' },
        ],
      },
    ],
    explain:
      'Allocating largest first keeps every block on its natural boundary, so nothing overlaps. 192.168.50.228 to .255 is still free for growth.',
    labs: ['subnetting-hosts'],
  },
  {
    id: 'prefix-sizing',
    type: 'fill',
    title: 'Size subnets for host counts',
    domain: '1.0',
    objective: '1.3',
    prompt: 'For each requirement, give the **longest prefix** (smallest subnet) that fits, and how many **usable** host addresses that subnet has.',
    columns: ['Prefix length', 'Usable hosts'],
    rowHeading: 'Requirement',
    rows: [
      { label: 'A campus VLAN with 500 hosts', blanks: [{ kind: 'mask', answer: '/23' }, { kind: 'number', answer: '510', why: '2^9 - 2 = 510.' }] },
      { label: 'A floor with 1,000 hosts', blanks: [{ kind: 'mask', answer: '/22' }, { kind: 'number', answer: '1022', why: '2^10 - 2 = 1,022.' }] },
      { label: 'A printer VLAN with 60 devices', blanks: [{ kind: 'mask', answer: '/26' }, { kind: 'number', answer: '62' }] },
      { label: 'A branch office with 14 hosts', blanks: [{ kind: 'mask', answer: '/28' }, { kind: 'number', answer: '14', why: '2^4 - 2 = 14: an exact fit.' }] },
      { label: 'A router-to-router link (no /31)', blanks: [{ kind: 'mask', answer: '/30' }, { kind: 'number', answer: '2' }] },
    ],
    explain: 'Usable hosts = 2^(host bits) - 2: the network and broadcast addresses cannot be assigned. Pick the fewest host bits whose usable count is at least the requirement.',
  },
  {
    id: 'ipv6-types',
    type: 'categorize',
    title: 'Classify IPv6 addresses',
    domain: '1.0',
    objective: '1.4',
    prompt: 'Drag each IPv6 address into the type it belongs to.',
    buckets: ['Global unicast', 'Unique local', 'Link-local', 'Multicast', 'Special'],
    items: [
      { label: '2001:db8:acad:1::10', bucket: 'Global unicast', why: '2000::/3. 2001:db8::/32 is reserved for documentation but is still global unicast space.' },
      { label: '2600:1f18:4a3::25', bucket: 'Global unicast' },
      { label: 'fd12:3456:789a:1::1', bucket: 'Unique local', why: 'fc00::/7, used with the L bit set: fd00::/8.' },
      { label: 'fe80::21a:2bff:fe3c:4d5e', bucket: 'Link-local', why: 'fe80::/10, never routed off the link.' },
      { label: 'fe80::1', bucket: 'Link-local' },
      { label: 'ff02::1', bucket: 'Multicast', why: 'All nodes on the link.' },
      { label: 'ff02::2', bucket: 'Multicast', why: 'All routers on the link: where router solicitations go.' },
      { label: 'ff02::1:ff3c:4d5e', bucket: 'Multicast', why: 'A solicited-node address, used by neighbor discovery in place of ARP.' },
      { label: '::1', bucket: 'Special', why: 'Loopback.' },
      { label: '::', bucket: 'Special', why: 'Unspecified: the source of a packet sent before the host has an address.' },
    ],
    explain: 'Learn the first hextet: 2xxx or 3xxx global unicast, fc/fd unique local, fe80 link-local, ff multicast. IPv6 has no broadcast; multicast does that job.',
    labs: ['ipv6-addressing'],
  },
  {
    id: 'ipv6-forms',
    type: 'fill',
    title: 'Compress and build IPv6 addresses',
    domain: '1.0',
    objective: '1.4',
    prompt:
      'Work out each address. Any valid way of writing it is accepted. The interface MAC address is **001A.2B3C.4D5E** and the LAN prefix is **2001:db8:acad:1::/64**.',
    columns: ['IPv6 address'],
    rowHeading: 'Task',
    rows: [
      { label: 'Shortest form of 2001:0db8:0000:0000:0000:ff00:0042:8329', blanks: [{ kind: 'ipv6', answer: '2001:db8::ff00:42:8329', why: 'Drop leading zeros in each hextet, then replace the one longest run of zero hextets with ::.' }] },
      { label: 'The /64 prefix that 2001:db8:cafe:12:abcd::5 belongs to', blanks: [{ kind: 'ipv6', answer: '2001:db8:cafe:12::', why: 'Keep the first four hextets, zero the rest.' }] },
      {
        label: 'The global address built with EUI-64',
        blanks: [{ kind: 'ipv6', answer: '2001:db8:acad:1:21a:2bff:fe3c:4d5e', why: 'Split the MAC in half, insert FFFE, and flip the seventh bit: 00 becomes 02.' }],
      },
      { label: 'The EUI-64 link-local address', blanks: [{ kind: 'ipv6', answer: 'fe80::21a:2bff:fe3c:4d5e', why: 'fe80::/64 plus the same interface ID.' }] },
    ],
    explain: 'EUI-64: 001A.2B3C.4D5E becomes 001A:2BFF:FE3C:4D5E, then the universal/local bit flips: 021A:2BFF:FE3C:4D5E. `ipv6 address 2001:db8:acad:1::/64 eui-64` does this on IOS.',
    labs: ['ipv6-addressing'],
  },
  {
    id: 'wireless-principles',
    type: 'match',
    title: 'Wireless bands, channels and security',
    domain: '1.0',
    objective: '1.5',
    prompt: 'Match each description to the term it describes. (Not every term is used.)',
    poolLabel: 'Terms',
    tokens: ['1, 6 and 11', '1, 5, 9 and 13', '2.4 GHz', '5 GHz', '6 GHz', 'SAE', 'PSK', '802.1X', 'Absorption', 'Reflection', 'Open'],
    slots: [
      { label: 'The non-overlapping 2.4 GHz channels used in North America', answer: '1, 6 and 11', why: '2.4 GHz channels are 5 MHz apart but about 22 MHz wide.' },
      { label: 'The band crowded by microwave ovens and Bluetooth', answer: '2.4 GHz' },
      { label: 'The band only Wi-Fi 6E and Wi-Fi 7 clients can use', answer: '6 GHz' },
      { label: 'The handshake WPA3-Personal uses in place of a pre-shared key exchange', answer: 'SAE', why: 'Simultaneous Authentication of Equals resists offline dictionary attacks.' },
      { label: 'Authenticates each user against a RADIUS server (Enterprise mode)', answer: '802.1X' },
      { label: 'Signal lost as RF passes through a concrete wall or a person', answer: 'Absorption' },
      { label: 'Signal bouncing off a metal filing cabinet', answer: 'Reflection' },
    ],
    explain: '5 GHz has many non-overlapping 20 MHz channels and less interference but shorter range. Personal modes share one passphrase (PSK on WPA2, SAE on WPA3); Enterprise authenticates each user with 802.1X.',
    labs: ['wlan-wpa2-psk', 'wlan-enterprise-guest'],
  },
  {
    id: 'client-connectivity',
    type: 'lab',
    title: 'Find out why three PCs are offline',
    domain: '1.0',
    objective: '1.6',
    prompt:
      'Four PCs share one LAN. PC1 reaches the server SRV at 172.16.1.100, but the others do not. Investigate from the PCs (`ipconfig`, `ipconfig /all`, `ping`) and from R1 (`show ip interface brief`), then answer the questions. You do not need to fix anything.',
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.10.1/24', note: 'LAN' },
      { device: 'R1', interface: 'Gi0/1', address: '172.16.1.1/24', note: 'servers' },
      { device: 'SRV', interface: 'Eth0', address: '172.16.1.100/24', gateway: '172.16.1.1' },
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
            ip address 172.16.1.1 255.255.255.0
            no shut`,
        },
        { hostname: 'SRV', kind: 'pc', at: [560, 0], ip: '172.16.1.100/24', gateway: '172.16.1.1' },
        { hostname: 'SW1', kind: 'switch', at: [300, 150] },
        { hostname: 'PC1', kind: 'pc', at: [60, 300], ip: '192.168.10.11/24', gateway: '192.168.10.1' },
        { hostname: 'PC2', kind: 'pc', at: [220, 300], ip: '192.168.10.12/24', gateway: '192.168.10.254' },
        { hostname: 'PC3', kind: 'pc', at: [380, 300], ip: '192.168.11.13/24', gateway: '192.168.10.1' },
        { hostname: 'PC4', kind: 'pc', at: [540, 300], ip: 'dhcp' },
      ],
      links: [
        ['R1 Gi0/1', 'SRV Eth0'],
        ['R1 Gi0/0', 'SW1 Gi0/8'],
        ['PC1 Eth0', 'SW1 Gi0/1'],
        ['PC2 Eth0', 'SW1 Gi0/2'],
        ['PC3 Eth0', 'SW1 Gi0/3'],
        ['PC4 Eth0', 'SW1 Gi0/4'],
      ],
    },
    tasks: [],
    questions: [
      {
        label: 'What is wrong on PC2?',
        options: ['Its subnet mask is wrong', 'Its default gateway does not exist on the LAN', 'Its IP address is a duplicate', 'Nothing: the server is down'],
        answer: 1,
        why: 'PC2 points at 192.168.10.254, but the router is 192.168.10.1. Local traffic works; anything off the subnet goes nowhere.',
      },
      {
        label: 'What can PC2 reach?',
        options: ['Nothing at all', 'PC1, but not SRV', 'SRV, but not PC1', 'Both PC1 and SRV'],
        answer: 1,
        why: 'Hosts on the same subnet talk directly with ARP; only remote traffic needs the gateway.',
      },
      {
        label: 'What is wrong on PC3?',
        options: ['Its address is in a different subnet from the LAN and its gateway', 'Its gateway is wrong', 'It has no DNS server', 'Its switch port is shut down'],
        answer: 0,
        why: '192.168.11.13/24 is not in 192.168.10.0/24, so the PC treats even its own gateway as unreachable.',
      },
      {
        label: 'PC4 shows a 169.254.x.x address. Why?',
        options: ['It is set to a static link-local address', 'It asked for an address by DHCP and no server answered', 'It received a duplicate address', 'IPv6 is disabled'],
        answer: 1,
        why: 'Windows falls back to APIPA (169.254.0.0/16) when DHCP fails. Nothing on this LAN runs a DHCP server.',
      },
    ],
    solution: {},
    explain:
      'Work from the host outward: `ipconfig` for the address, mask and gateway; ping the gateway; then ping beyond it. The symptom tells you which layer to look at: a 169.254 address means DHCP, a gateway that does not answer means addressing or VLANs.',
    labs: ['fix-the-office', 'dhcp-server'],
  },
  {
    id: 'dhcp-pool',
    type: 'lab',
    title: 'Turn the router into a DHCP server',
    domain: '1.0',
    objective: '1.7',
    prompt: `PC1 and PC2 are DHCP clients but no server answers, so they fell back to APIPA. Configure **R1** as the DHCP server for 192.168.40.0/24:

- Never lease 192.168.40.1 to 192.168.40.30 (the router, printers and access points live there)
- A pool named \`LAB\` that hands out the network, gateway 192.168.40.1 and DNS server 192.168.40.5
- Renew both PCs with \`ipconfig /renew\``,
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.40.1/24' },
      { device: 'PRINTER', interface: 'Eth0', address: '192.168.40.20/24', note: 'static' },
      { device: 'PC1', interface: 'Eth0', address: 'DHCP' },
      { device: 'PC2', interface: 'Eth0', address: 'DHCP' },
    ],
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [300, 0],
          config: `conf t
            int g0/0
            ip address 192.168.40.1 255.255.255.0
            no shut`,
        },
        { hostname: 'SW1', kind: 'switch', at: [300, 150] },
        { hostname: 'PC1', kind: 'pc', at: [100, 300], ip: 'dhcp' },
        { hostname: 'PC2', kind: 'pc', at: [300, 320], ip: 'dhcp' },
        { hostname: 'PRINTER', kind: 'pc', at: [500, 300], ip: '192.168.40.20/24', gateway: '192.168.40.1' },
      ],
      links: [
        ['R1 Gi0/0', 'SW1 Gi0/8'],
        ['PC1 Eth0', 'SW1 Gi0/1'],
        ['PC2 Eth0', 'SW1 Gi0/2'],
        ['PRINTER Eth0', 'SW1 Gi0/3'],
      ],
    },
    tasks: [
      { text: 'The printer address is never leased', check: { type: 'dhcpExcluded', device: 'R1', address: '192.168.40.20' }, hint: '`ip dhcp excluded-address 192.168.40.1 192.168.40.30` in global config.' },
      { text: 'The last reserved address (.30) is never leased', check: { type: 'dhcpExcluded', device: 'R1', address: '192.168.40.30' } },
      { text: 'A pool serves 192.168.40.0/24 with gateway 192.168.40.1', check: { type: 'dhcpPool', device: 'R1', network: '192.168.40.0', prefix: 24, defaultRouter: '192.168.40.1' }, hint: '`ip dhcp pool LAB`, `network 192.168.40.0 255.255.255.0`, `default-router 192.168.40.1`, `dns-server 192.168.40.5`.' },
      { text: 'PC1 holds a lease with the right gateway', check: { type: 'dhcpLease', device: 'PC1', network: '192.168.40.0', prefix: 24, gateway: '192.168.40.1' }, hint: '`ipconfig /renew` on PC1.' },
      { text: 'PC2 holds a lease with the right gateway', check: { type: 'dhcpLease', device: 'PC2', network: '192.168.40.0', prefix: 24, gateway: '192.168.40.1' } },
    ],
    questions: [
      {
        label: 'Which address does the first PC to renew receive?',
        options: ['192.168.40.1', '192.168.40.2', '192.168.40.31', '192.168.40.254'],
        answer: 2,
        why: 'The IOS DHCP server leases the lowest free address that is not excluded.',
      },
      {
        label: 'Which DHCP message does the client broadcast first?',
        options: ['Request', 'Offer', 'Discover', 'Acknowledge'],
        answer: 2,
        why: 'Discover, Offer, Request, Acknowledge: DORA.',
      },
    ],
    solution: {
      R1: `enable
        conf t
        ip dhcp excluded-address 192.168.40.1 192.168.40.30
        ip dhcp pool LAB
        network 192.168.40.0 255.255.255.0
        default-router 192.168.40.1
        dns-server 192.168.40.5
        end`,
      PC1: 'ipconfig /renew',
      PC2: 'ipconfig /renew',
    },
    explain: 'Exclusions are global (`ip dhcp excluded-address`), not part of the pool. `show ip dhcp binding` lists every lease by client MAC address. If the clients were on another subnet, the router facing them would need `ip helper-address` to relay the broadcasts.',
    labs: ['dhcp-server', 'dhcp-relay'],
  },
];
