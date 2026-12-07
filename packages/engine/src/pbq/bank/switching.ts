import type { Pbq } from '../types';

const PCS_VLANS: { hostname: string; ip: string; sw: string; port: string }[] = [
  { hostname: 'PC1', ip: '10.10.0.11/24', sw: 'SW1', port: 'Gi0/1' },
  { hostname: 'CAM1', ip: '10.20.0.11/24', sw: 'SW1', port: 'Gi0/2' },
  { hostname: 'PC2', ip: '10.10.0.12/24', sw: 'SW2', port: 'Gi0/1' },
  { hostname: 'CAM2', ip: '10.20.0.12/24', sw: 'SW2', port: 'Gi0/2' },
];

const LACP_SWITCH = `conf t
  vlan 30
  name WIRELESS
  int g0/5
  switchport mode access
  switchport access vlan 30`;

/** Domain 2.0: Switching and Network Access. Every question is original. */
export const switchingPbqs: Pbq[] = [
  {
    id: 'vlan-trunk',
    type: 'lab',
    title: 'Separate staff and cameras with VLANs',
    domain: '2.0',
    objective: '2.1',
    prompt: `Two new switches are cabled but unconfigured. Put the PCs and IP cameras in their own VLANs, across both switches:

- VLAN **10** named \`STAFF\` and VLAN **20** named \`CAMERAS\` on both switches
- Gi0/1 on each switch is an access port in VLAN 10 (PCs); Gi0/2 is an access port in VLAN 20 (cameras)
- Gi0/8 joins the switches: make it an 802.1Q trunk carrying **only** VLANs 10 and 20`,
    addressing: PCS_VLANS.map((p) => ({ device: p.hostname, interface: 'Eth0', address: p.ip, note: `${p.sw} ${p.port}` })),
    topology: {
      devices: [
        { hostname: 'SW1', kind: 'switch', at: [100, 0] },
        { hostname: 'SW2', kind: 'switch', at: [500, 0] },
        { hostname: 'PC1', kind: 'pc', at: [0, 200], ip: '10.10.0.11/24' },
        { hostname: 'CAM1', kind: 'pc', at: [200, 200], ip: '10.20.0.11/24' },
        { hostname: 'PC2', kind: 'pc', at: [400, 200], ip: '10.10.0.12/24' },
        { hostname: 'CAM2', kind: 'pc', at: [600, 200], ip: '10.20.0.12/24' },
      ],
      links: [['SW1 Gi0/8', 'SW2 Gi0/8'], ...PCS_VLANS.map((p): [string, string] => [`${p.hostname} Eth0`, `${p.sw} ${p.port}`])],
    },
    tasks: [
      { text: 'SW1 has VLAN 10 STAFF', check: { type: 'vlan', device: 'SW1', id: 10, name: 'STAFF' }, hint: '`vlan 10`, then `name STAFF`.' },
      { text: 'SW1 has VLAN 20 CAMERAS', check: { type: 'vlan', device: 'SW1', id: 20, name: 'CAMERAS' } },
      { text: 'SW2 has VLAN 10 STAFF', check: { type: 'vlan', device: 'SW2', id: 10, name: 'STAFF' } },
      { text: 'SW2 has VLAN 20 CAMERAS', check: { type: 'vlan', device: 'SW2', id: 20, name: 'CAMERAS' } },
      { text: 'SW1 Gi0/1 is in VLAN 10', check: { type: 'accessVlan', device: 'SW1', interface: 'Gi0/1', vlan: 10 }, hint: '`interface g0/1`, `switchport mode access`, `switchport access vlan 10`.' },
      { text: 'SW1 Gi0/2 is in VLAN 20', check: { type: 'accessVlan', device: 'SW1', interface: 'Gi0/2', vlan: 20 } },
      { text: 'SW2 Gi0/1 is in VLAN 10', check: { type: 'accessVlan', device: 'SW2', interface: 'Gi0/1', vlan: 10 } },
      { text: 'SW2 Gi0/2 is in VLAN 20', check: { type: 'accessVlan', device: 'SW2', interface: 'Gi0/2', vlan: 20 } },
      { text: 'SW1 Gi0/8 trunks only VLANs 10 and 20', check: { type: 'trunk', device: 'SW1', interface: 'Gi0/8', allowed: [10, 20] }, hint: '`switchport mode trunk`, then `switchport trunk allowed vlan 10,20`.' },
      { text: 'SW2 Gi0/8 trunks only VLANs 10 and 20', check: { type: 'trunk', device: 'SW2', interface: 'Gi0/8', allowed: [10, 20] } },
      { text: 'PC1 reaches PC2', check: { type: 'ping', from: 'PC1', to: '10.10.0.12', expect: 'success' } },
      { text: 'CAM1 reaches CAM2', check: { type: 'ping', from: 'CAM1', to: '10.20.0.12', expect: 'success' } },
    ],
    questions: [
      {
        label: 'With no further settings, which VLAN is native on the trunk?',
        options: ['VLAN 1', 'VLAN 10', 'VLAN 20', 'None: every frame is tagged'],
        answer: 0,
        why: 'The native VLAN defaults to 1. Its frames cross untagged, even when VLAN 1 is not in the allowed list.',
      },
    ],
    solution: Object.fromEntries(
      ['SW1', 'SW2'].map((sw) => [
        sw,
        `enable
          conf t
          vlan 10
          name STAFF
          vlan 20
          name CAMERAS
          int g0/1
          switchport mode access
          switchport access vlan 10
          int g0/2
          switchport mode access
          switchport access vlan 20
          int g0/8
          switchport mode trunk
          switchport trunk allowed vlan 10,20
          end`,
      ]),
    ),
    explain:
      'Verify with `show vlan brief` (access ports per VLAN) and `show interfaces trunk` (mode, native VLAN, allowed and forwarding VLANs). A trunk only carries VLANs that exist on the switch, are allowed, and are not pruned.',
    labs: ['vlans-basic', 'trunk-two-switches'],
  },
  {
    id: 'lacp-three-links',
    type: 'lab',
    title: 'Bundle three uplinks with LACP',
    domain: '2.0',
    objective: '2.1.c',
    prompt: `SW1 and SW2 are joined by three links (Gi0/1 to Gi0/3). Spanning tree blocks two of them. Bundle all three into **Port-channel 1** using **LACP**, with **both** switches actively negotiating, and make the port-channel an 802.1Q trunk so the wireless VLAN (30) crosses it.`,
    addressing: [
      { device: 'AP1', interface: 'Eth0', address: '10.30.0.11/24', note: 'SW1 Gi0/5, VLAN 30' },
      { device: 'AP2', interface: 'Eth0', address: '10.30.0.12/24', note: 'SW2 Gi0/5, VLAN 30' },
    ],
    topology: {
      devices: [
        { hostname: 'SW1', kind: 'switch', at: [100, 0], config: LACP_SWITCH },
        { hostname: 'SW2', kind: 'switch', at: [500, 0], config: LACP_SWITCH },
        { hostname: 'AP1', kind: 'pc', at: [100, 200], ip: '10.30.0.11/24' },
        { hostname: 'AP2', kind: 'pc', at: [500, 200], ip: '10.30.0.12/24' },
      ],
      links: [
        ['SW1 Gi0/1', 'SW2 Gi0/1'],
        ['SW1 Gi0/2', 'SW2 Gi0/2'],
        ['SW1 Gi0/3', 'SW2 Gi0/3'],
        ['AP1 Eth0', 'SW1 Gi0/5'],
        ['AP2 Eth0', 'SW2 Gi0/5'],
      ],
    },
    tasks: [
      { text: 'SW1 bundles all three links into Po1 with LACP', check: { type: 'etherchannel', device: 'SW1', group: 1, bundled: 3, protocol: 'lacp' }, hint: '`interface range g0/1 - 3`, then `channel-group 1 mode active`.' },
      { text: 'SW2 bundles all three links into Po1 with LACP', check: { type: 'etherchannel', device: 'SW2', group: 1, bundled: 3, protocol: 'lacp' } },
      { text: 'SW1 negotiates actively', check: { type: 'runningConfig', device: 'SW1', contains: 'channel-group 1 mode active' } },
      { text: 'SW2 negotiates actively', check: { type: 'runningConfig', device: 'SW2', contains: 'channel-group 1 mode active' } },
      { text: 'Po1 is a trunk on SW1', check: { type: 'trunk', device: 'SW1', interface: 'Po1' }, hint: '`interface port-channel 1`, `switchport mode trunk`.' },
      { text: 'Po1 is a trunk on SW2', check: { type: 'trunk', device: 'SW2', interface: 'Po1' } },
      { text: 'AP1 reaches AP2 in VLAN 30', check: { type: 'ping', from: 'AP1', to: '10.30.0.12', expect: 'success' } },
    ],
    questions: [
      {
        label: 'In `show etherchannel summary`, which flag marks a port that is bundled in the port-channel?',
        options: ['(P)', '(s)', '(I)', '(D)'],
        answer: 0,
        why: 'P = bundled in port-channel; s = suspended; I = stand-alone; D = down. A healthy Po1 shows (SU): layer 2, in use.',
      },
      {
        label: 'Which mode would form an LACP channel with a neighbor set to passive?',
        options: ['passive', 'active', 'desirable', 'auto'],
        answer: 1,
        why: 'Passive only answers; at least one side must be active. Desirable and auto are PAgP modes.',
      },
    ],
    solution: Object.fromEntries(
      ['SW1', 'SW2'].map((sw) => [
        sw,
        `enable
          conf t
          interface range g0/1 - 3
          channel-group 1 mode active
          interface port-channel 1
          switchport mode trunk
          end`,
      ]),
    ),
    explain: 'All members must match: speed, duplex, mode (access or trunk), and VLANs. Spanning tree sees the bundle as one port, so no member is blocked and traffic is spread across links by a hash of addresses.',
    labs: ['etherchannel-lacp', 'etherchannel-troubleshoot'],
  },
  {
    id: 'stp-election-order',
    type: 'order',
    title: 'How spanning tree builds the tree',
    domain: '2.0',
    objective: '2.5.a',
    prompt: 'Put the steps spanning tree uses to build a loop-free topology in order, first step at the top.',
    steps: [
      { label: 'Elect the root bridge: the lowest bridge ID (priority, then MAC address)', why: 'Everything else is measured relative to the root.' },
      { label: 'Each non-root switch picks the port with the lowest cost to the root as its root port' },
      { label: 'If costs tie: prefer the port whose neighbor has the lowest bridge ID' },
      { label: 'If still tied: prefer the lowest neighbor port priority, then the lowest neighbor port number' },
      { label: 'On every segment, the port on the switch with the lowest cost to the root becomes designated' },
      { label: 'Every port left over becomes an alternate port and discards' },
    ],
    explain: 'Root bridge, then root ports, then designated ports, then the rest block. The tie-breakers for the root port always compare what the neighbor advertises: its bridge ID, then its port priority and number.',
    labs: ['stp-root-bridge'],
  },
  {
    id: 'rstp-roles',
    type: 'match',
    title: 'Rapid PVST+ roles, states and guards',
    domain: '2.0',
    objective: '2.5.b',
    prompt: 'Match each description to the Rapid PVST+ term. (Two terms are not used.)',
    poolLabel: 'Terms',
    tokens: ['Root port', 'Designated port', 'Alternate port', 'Backup port', 'PortFast', 'BPDU guard', 'Root guard', 'Loop guard', 'Discarding', 'Blocking', 'Listening'],
    slots: [
      { label: "A non-root switch's one forwarding port with the best path to the root", answer: 'Root port' },
      { label: 'The forwarding port on a segment, on the switch with the lowest cost to the root', answer: 'Designated port' },
      { label: 'A discarding port that offers a backup path to the root through another switch', answer: 'Alternate port' },
      { label: 'A discarding port backing up a designated port of the same switch on a shared segment', answer: 'Backup port' },
      { label: 'Lets a port facing an end host forward immediately', answer: 'PortFast' },
      { label: 'Err-disables an edge port as soon as it receives a BPDU', answer: 'BPDU guard' },
      { label: 'Puts a port in root-inconsistent state if a better root bridge appears through it', answer: 'Root guard' },
      { label: 'Stops a non-designated port from forwarding when its BPDUs stop arriving', answer: 'Loop guard' },
      { label: 'The RSTP port state that replaces blocking and listening', answer: 'Discarding' },
    ],
    explain: 'RSTP has three states (discarding, learning, forwarding). Blocking and listening are 802.1D states. Guards protect the design: BPDU guard on edge ports, root guard where the root must never appear, loop guard on alternate and root ports.',
    labs: ['stp-portfast-bpduguard', 'stp-root-bridge'],
  },
  {
    id: 'cdp-vs-lldp',
    type: 'categorize',
    title: 'CDP, LLDP or both?',
    domain: '2.0',
    objective: '2.3',
    prompt: 'Sort each fact by the discovery protocol it is true for.',
    buckets: ['CDP only', 'LLDP only', 'Both'],
    items: [
      { label: 'Cisco proprietary', bucket: 'CDP only' },
      { label: 'IEEE 802.1AB standard', bucket: 'LLDP only' },
      { label: 'Runs by default on Cisco IOS devices', bucket: 'CDP only' },
      { label: 'Must be turned on globally with a `run` command on most Cisco IOS devices', bucket: 'LLDP only', why: '`lldp run`.' },
      { label: 'Sends every 60 seconds with a 180-second holdtime by default', bucket: 'CDP only' },
      { label: 'Sends every 30 seconds with a 120-second holdtime by default', bucket: 'LLDP only' },
      { label: 'Transmit and receive can be turned off separately per interface', bucket: 'LLDP only', why: '`no lldp transmit` and `no lldp receive`.' },
      { label: 'Advertises the neighbor management IP address, shown with `neighbors detail`', bucket: 'Both' },
      { label: 'A Layer 2 protocol that works without IP addresses configured', bucket: 'Both' },
    ],
    explain: 'Use them to check documentation against reality: `show cdp neighbors` and `show lldp neighbors` list the device ID, local port, platform and remote port.',
    labs: ['cdp-lldp-map'],
  },
];
