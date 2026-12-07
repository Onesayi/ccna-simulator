import type { Pbq } from '../types';

const NEXT_HOPS = ['10.0.0.2', '10.0.0.3', '10.0.0.4', '10.0.0.5', '10.0.0.7', '10.0.0.8'];

/** Domain 3.0: IP Routing. Every question is original. */
export const routingPbqs: Pbq[] = [
  {
    id: 'route-lookup',
    type: 'lab',
    title: 'Read the routing table',
    domain: '3.0',
    objective: '3.1',
    prompt:
      'R1 has several overlapping static routes. Open R1, run `show ip route` (and `show running-config | include ip route` to see every configured route), then pick the next hop R1 uses for each destination.',
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [300, 0],
          config: `conf t
            int g0/0
            ip address 10.0.0.1 255.255.255.0
            no shut
            exit
            ip route 172.16.0.0 255.255.0.0 10.0.0.2
            ip route 172.16.4.0 255.255.252.0 10.0.0.3
            ip route 172.16.5.0 255.255.255.0 10.0.0.4
            ip route 0.0.0.0 0.0.0.0 10.0.0.5
            ip route 192.168.100.0 255.255.255.0 10.0.0.7 200
            ip route 192.168.100.0 255.255.255.0 10.0.0.8`,
        },
        { hostname: 'SW1', kind: 'switch', at: [300, 160] },
      ],
      links: [['R1 Gi0/0', 'SW1 Gi0/8']],
    },
    tasks: [],
    questions: [
      { label: 'A packet to 172.16.5.77', options: NEXT_HOPS, answer: 2, why: '172.16.5.0/24 is the longest prefix that matches.' },
      { label: 'A packet to 172.16.6.10', options: NEXT_HOPS, answer: 1, why: '172.16.4.0/22 covers 172.16.4.0 to 172.16.7.255; the /24 does not match.' },
      { label: 'A packet to 172.16.9.1', options: NEXT_HOPS, answer: 0, why: 'Only the /16 (and the default) match.' },
      { label: 'A packet to 172.17.0.1', options: NEXT_HOPS, answer: 3, why: 'Nothing more specific matches, so the default route (gateway of last resort) is used.' },
      { label: 'A packet to 192.168.100.9', options: NEXT_HOPS, answer: 5, why: 'Two routes to the same /24: AD 1 beats the floating static at AD 200, which stays out of the table.' },
      {
        label: 'What does [1/0] mean on a static route?',
        options: ['Administrative distance 1, metric 0', 'Metric 1, hop count 0', 'Interface 1, subinterface 0', 'Priority 1, weight 0'],
        answer: 0,
        why: '[AD/metric]. An OSPF route shows something like [110/3].',
      },
    ],
    solution: {},
    explain: 'The router picks the longest matching prefix first. Administrative distance only decides between routes to the exact same prefix and length, and the metric only between routes from the same source.',
    labs: ['static-routing', 'floating-static'],
  },
  {
    id: 'dual-isp-statics',
    type: 'lab',
    title: 'Primary and backup default routes',
    domain: '3.0',
    objective: '3.2',
    prompt: `The branch router R1 has two internet links. Configure its static routes:

- A **default route** through ISP1 (203.0.113.2)
- A **floating** default route through ISP2 (198.51.100.2) with administrative distance **5**, used only if the ISP1 route fails
- A **host route** to the monitoring server 192.0.2.10 through ISP2, which is the only provider that can reach it`,
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.1.1/24', note: 'LAN' },
      { device: 'R1', interface: 'Gi0/1', address: '203.0.113.1/30', note: 'to ISP1' },
      { device: 'R1', interface: 'Gi0/2', address: '198.51.100.1/30', note: 'to ISP2' },
      { device: 'ISP1', interface: 'Lo0', address: '8.8.8.8/32', note: 'internet' },
      { device: 'ISP2', interface: 'Lo0', address: '192.0.2.10/32', note: 'monitoring server' },
      { device: 'PC1', interface: 'Eth0', address: '192.168.1.10/24', gateway: '192.168.1.1' },
    ],
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [300, 150],
          config: `conf t
            int g0/0
            ip address 192.168.1.1 255.255.255.0
            no shut
            int g0/1
            ip address 203.0.113.1 255.255.255.252
            no shut
            int g0/2
            ip address 198.51.100.1 255.255.255.252
            no shut`,
        },
        {
          hostname: 'ISP1',
          kind: 'router',
          at: [100, 0],
          config: `conf t
            int g0/1
            ip address 203.0.113.2 255.255.255.252
            no shut
            int lo0
            ip address 8.8.8.8 255.255.255.255
            exit
            ip route 192.168.1.0 255.255.255.0 203.0.113.1`,
        },
        {
          hostname: 'ISP2',
          kind: 'router',
          at: [500, 0],
          config: `conf t
            int g0/1
            ip address 198.51.100.2 255.255.255.252
            no shut
            int lo0
            ip address 192.0.2.10 255.255.255.255
            exit
            ip route 192.168.1.0 255.255.255.0 198.51.100.1`,
        },
        { hostname: 'PC1', kind: 'pc', at: [300, 320], ip: '192.168.1.10/24', gateway: '192.168.1.1' },
      ],
      links: [
        ['R1 Gi0/1', 'ISP1 Gi0/1'],
        ['R1 Gi0/2', 'ISP2 Gi0/1'],
        ['PC1 Eth0', 'R1 Gi0/0'],
      ],
    },
    tasks: [
      { text: 'The default route through ISP1 is installed', check: { type: 'route', device: 'R1', network: '0.0.0.0', prefix: 0, code: 'S', nextHop: '203.0.113.2' }, hint: '`ip route 0.0.0.0 0.0.0.0 203.0.113.2`.' },
      { text: 'A floating default through ISP2 with AD 5 is configured', check: { type: 'staticRoute', device: 'R1', network: '0.0.0.0', prefix: 0, nextHop: '198.51.100.2', ad: 5 }, hint: '`ip route 0.0.0.0 0.0.0.0 198.51.100.2 5`.' },
      { text: 'A host route to 192.0.2.10 points at ISP2', check: { type: 'route', device: 'R1', network: '192.0.2.10', prefix: 32, code: 'S', nextHop: '198.51.100.2' }, hint: '`ip route 192.0.2.10 255.255.255.255 198.51.100.2`.' },
      { text: 'PC1 reaches the internet (8.8.8.8)', check: { type: 'ping', from: 'PC1', to: '8.8.8.8', expect: 'success' } },
      { text: 'PC1 reaches the monitoring server', check: { type: 'ping', from: 'PC1', to: '192.0.2.10', expect: 'success' } },
    ],
    questions: [
      {
        label: 'Is the floating default route in the routing table while ISP1 is up?',
        options: ['Yes, both defaults load-balance', 'No: AD 5 loses to AD 1, so it waits until the primary route is removed', 'Yes, but only for traffic to ISP2', 'No: floating routes never appear in the table'],
        answer: 1,
        why: 'A floating static sits in the configuration with a worse AD and is installed only when the better route disappears.',
      },
    ],
    solution: {
      R1: `enable
        conf t
        ip route 0.0.0.0 0.0.0.0 203.0.113.2
        ip route 0.0.0.0 0.0.0.0 198.51.100.2 5
        ip route 192.0.2.10 255.255.255.255 198.51.100.2
        end`,
    },
    explain: 'Default route: 0.0.0.0/0. Network route: a whole subnet. Host route: a /32. Floating static: the same prefix with a higher AD than the route it backs up.',
    labs: ['default-route', 'floating-static'],
  },
  {
    id: 'ospf-new-branch',
    type: 'lab',
    title: 'Add a branch router to OSPF',
    domain: '3.0',
    objective: '3.3',
    prompt: `HQ router R1 already runs OSPF process 1 in area 0. A new branch router, R3, is cabled and addressed. Configure OSPF on **R3** only:

- Process **1**, router ID **3.3.3.3**
- Advertise the link to R1 (10.0.13.0/30) and the branch LAN (192.168.3.0/24) in area 0
- No hellos out of the LAN port, which has only PCs on it`,
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.1.1/24', note: 'HQ LAN' },
      { device: 'R1', interface: 'Gi0/2', address: '10.0.13.1/30', note: 'to R3' },
      { device: 'R3', interface: 'Gi0/1', address: '10.0.13.2/30', note: 'to R1' },
      { device: 'R3', interface: 'Gi0/0', address: '192.168.3.1/24', note: 'branch LAN' },
      { device: 'PC1', interface: 'Eth0', address: '192.168.1.10/24', gateway: '192.168.1.1' },
      { device: 'PC3', interface: 'Eth0', address: '192.168.3.10/24', gateway: '192.168.3.1' },
    ],
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [100, 0],
          config: `conf t
            int g0/0
            ip address 192.168.1.1 255.255.255.0
            no shut
            int g0/2
            ip address 10.0.13.1 255.255.255.252
            no shut
            router ospf 1
            router-id 1.1.1.1
            network 192.168.1.0 0.0.0.255 area 0
            network 10.0.13.0 0.0.0.3 area 0
            passive-interface g0/0`,
        },
        {
          hostname: 'R3',
          kind: 'router',
          at: [500, 0],
          config: `conf t
            int g0/0
            ip address 192.168.3.1 255.255.255.0
            no shut
            int g0/1
            ip address 10.0.13.2 255.255.255.252
            no shut`,
        },
        { hostname: 'PC1', kind: 'pc', at: [100, 200], ip: '192.168.1.10/24', gateway: '192.168.1.1' },
        { hostname: 'PC3', kind: 'pc', at: [500, 200], ip: '192.168.3.10/24', gateway: '192.168.3.1' },
      ],
      links: [
        ['R1 Gi0/2', 'R3 Gi0/1'],
        ['PC1 Eth0', 'R1 Gi0/0'],
        ['PC3 Eth0', 'R3 Gi0/0'],
      ],
    },
    tasks: [
      { text: 'R3 uses router ID 3.3.3.3', check: { type: 'ospfRouterId', device: 'R3', routerId: '3.3.3.3' }, hint: '`router ospf 1`, then `router-id 3.3.3.3` before any network statement.' },
      { text: 'R3 is FULL with R1', check: { type: 'ospfNeighbor', device: 'R3', neighbor: '1.1.1.1' }, hint: '`network 10.0.13.0 0.0.0.3 area 0`.' },
      { text: "R3's LAN port is passive", check: { type: 'ospfInterface', device: 'R3', interface: 'Gi0/0', passive: true }, hint: '`passive-interface g0/0`.' },
      { text: 'R1 learns 192.168.3.0/24 from OSPF', check: { type: 'route', device: 'R1', network: '192.168.3.0', prefix: 24, code: 'O' }, hint: '`network 192.168.3.0 0.0.0.255 area 0`.' },
      { text: 'PC3 reaches PC1', check: { type: 'ping', from: 'PC3', to: '192.168.1.10', expect: 'success' } },
    ],
    questions: [
      {
        label: "R3's route to 192.168.1.0/24 shows [110/2]. What is the 2?",
        options: ['The hop count', 'The OSPF cost: the sum of the outgoing interface costs', 'The number of equal-cost paths', 'The area number'],
        answer: 1,
        why: 'Gigabit links cost 1 each with the default reference bandwidth: R3 Gi0/1 plus R1 Gi0/0.',
      },
      {
        label: 'Why do R1 and R3 elect a DR on their link?',
        options: ['OSPF always elects a DR', 'Ethernet interfaces default to the broadcast network type', 'Because R1 has the lower router ID', 'Because the link is a /30'],
        answer: 1,
        why: '`ip ospf network point-to-point` on both ends would skip the election and speed up adjacency.',
      },
    ],
    solution: {
      R3: `enable
        conf t
        router ospf 1
        router-id 3.3.3.3
        network 10.0.13.0 0.0.0.3 area 0
        network 192.168.3.0 0.0.0.255 area 0
        passive-interface g0/0
        end`,
    },
    explain: 'Network statements use wildcard masks and match interfaces, not routes. Neighbors must agree on area, subnet, hello and dead timers, and MTU. Passive interfaces are still advertised but send no hellos.',
    labs: ['ospf-single-area', 'ospf-troubleshoot'],
  },
  {
    id: 'hsrp-status',
    type: 'lab',
    title: 'Interpret HSRP status',
    domain: '3.0',
    objective: '3.4',
    prompt: 'R1 and R2 share the LAN gateway with HSRP. Run `show standby` and `show standby brief` on both routers, then answer the questions.',
    addressing: [
      { device: 'R1', interface: 'Gi0/0', address: '192.168.10.2/24' },
      { device: 'R2', interface: 'Gi0/0', address: '192.168.10.3/24' },
      { device: 'PC1', interface: 'Eth0', address: '192.168.10.11/24', gateway: '192.168.10.1' },
    ],
    topology: {
      devices: [
        {
          hostname: 'R1',
          kind: 'router',
          at: [100, 0],
          config: `conf t
            int g0/0
            ip address 192.168.10.2 255.255.255.0
            standby 10 ip 192.168.10.1
            standby 10 priority 90
            no shut`,
        },
        {
          hostname: 'R2',
          kind: 'router',
          at: [500, 0],
          config: `conf t
            int g0/0
            ip address 192.168.10.3 255.255.255.0
            standby 10 ip 192.168.10.1
            standby 10 priority 120
            standby 10 preempt
            no shut`,
        },
        { hostname: 'SW1', kind: 'switch', at: [300, 150] },
        { hostname: 'PC1', kind: 'pc', at: [300, 300], ip: '192.168.10.11/24', gateway: '192.168.10.1' },
      ],
      links: [
        ['R1 Gi0/0', 'SW1 Gi0/7'],
        ['R2 Gi0/0', 'SW1 Gi0/8'],
        ['PC1 Eth0', 'SW1 Gi0/1'],
      ],
    },
    tasks: [],
    questions: [
      { label: 'Which router forwards the PCs’ traffic?', options: ['R1', 'R2', 'Both, load-balanced', 'Neither'], answer: 1, why: 'R2 is Active: priority 120 beats 90.' },
      { label: 'What default gateway should PC1 use?', options: ['192.168.10.1', '192.168.10.2', '192.168.10.3', '192.168.10.254'], answer: 0, why: 'Hosts point at the virtual IP, never at a real router address.' },
      {
        label: 'Which virtual MAC address answers ARP for the gateway (HSRP version 1)?',
        options: ['0000.0c07.ac0a', '0000.0c07.ac10', '0000.5e00.010a', '0000.0c9f.f00a'],
        answer: 0,
        why: '0000.0c07.acXX, where XX is the group number in hex: 10 is 0a.',
      },
      {
        label: 'R2 reloads and comes back. What happens?',
        options: ['R1 stays active: preemption is off on R1', 'R2 takes the active role back, because it has preempt and the higher priority', 'Both become active', 'The group stays down until cleared'],
        answer: 1,
        why: 'Preempt on the higher-priority router lets it reclaim Active. Without it, the current Active keeps the role.',
      },
    ],
    solution: {},
    explain: '`show standby brief` lists each group: interface, group, priority, P (preempt), state, the active and standby routers and the virtual IP. Default priority is 100; ties go to the higher interface IP.',
    labs: ['hsrp-basic', 'hsrp-troubleshoot'],
  },
  {
    id: 'packet-life',
    type: 'order',
    title: 'The life of a packet across a router',
    domain: '3.0',
    objective: '3.1',
    prompt: 'PC1 (192.168.1.10) pings a server on another subnet for the first time. Every ARP cache is empty. Put the events in order.',
    steps: [
      { label: 'PC1 compares the server address with its own subnet and sees it is remote', why: 'Remote destinations go to the default gateway.' },
      { label: 'PC1 broadcasts an ARP request for its default gateway' },
      { label: 'PC1 sends the frame to the gateway MAC, with the server IP as the destination' },
      { label: 'The switch forwards the frame using its MAC address table' },
      { label: 'The router strips the frame and finds the longest-prefix match for the server' },
      { label: 'The router ARPs for the server on the exit interface' },
      { label: 'The router builds a new frame with its own MAC as the source and forwards the packet' },
    ],
    explain: 'The IP addresses stay the same end to end (without NAT); the MAC addresses change at every routed hop. The TTL drops by one at each router.',
    labs: ['capture-the-fault'],
  },
  {
    id: 'admin-distance',
    type: 'fill',
    title: 'Administrative distances',
    domain: '3.0',
    objective: '3.1',
    prompt: 'Type the default administrative distance for each route source on a Cisco router.',
    columns: ['Default AD'],
    rowHeading: 'Route source',
    rows: [
      { label: 'Connected interface', blanks: [{ kind: 'number', answer: '0' }] },
      { label: 'Static route', blanks: [{ kind: 'number', answer: '1' }] },
      { label: 'External BGP (eBGP)', blanks: [{ kind: 'number', answer: '20' }] },
      { label: 'Internal EIGRP', blanks: [{ kind: 'number', answer: '90' }] },
      { label: 'OSPF', blanks: [{ kind: 'number', answer: '110' }] },
      { label: 'RIP', blanks: [{ kind: 'number', answer: '120' }] },
      { label: 'External EIGRP', blanks: [{ kind: 'number', answer: '170' }] },
      { label: 'Internal BGP (iBGP)', blanks: [{ kind: 'number', answer: '200' }] },
    ],
    explain: 'Lower is more trusted. 255 means the route is never used. A floating static route borrows this scale: give it an AD above the route it backs up.',
    labs: ['floating-static'],
  },
  {
    id: 'hsrp-vs-vrrp',
    type: 'categorize',
    title: 'HSRP, VRRP or both?',
    domain: '3.0',
    objective: '3.4',
    prompt: 'Sort each statement by the first hop redundancy protocol it is true for.',
    buckets: ['HSRP', 'VRRP', 'Both'],
    items: [
      { label: 'Cisco proprietary', bucket: 'HSRP' },
      { label: 'An IETF open standard', bucket: 'VRRP' },
      { label: 'Routers are Active or Standby', bucket: 'HSRP' },
      { label: 'Routers are Master or Backup', bucket: 'VRRP' },
      { label: 'Virtual MAC 0000.0c07.acXX in version 1', bucket: 'HSRP' },
      { label: 'Virtual MAC 0000.5e00.01XX', bucket: 'VRRP' },
      { label: 'Preemption is off unless configured', bucket: 'HSRP', why: 'VRRP preempts by default.' },
      { label: 'The virtual IP may be a real interface address of one router', bucket: 'VRRP', why: 'That router is the address owner, with priority 255.' },
      { label: 'Default priority 100; the highest priority wins', bucket: 'Both' },
      { label: 'Hosts use the virtual IP as their default gateway', bucket: 'Both' },
    ],
    explain: 'Both give hosts one gateway address that survives a router failure. GLBP (Cisco) adds load balancing across several routers.',
    labs: ['hsrp-basic', 'vrrp-basic'],
  },
];
