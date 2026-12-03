import type { LabDefinition } from '../types';

const R1_LAN = `conf t
  int g0/0
  ip address 192.168.1.1 255.255.255.0
  no shut
  int g0/1
  ip address 10.0.12.1 255.255.255.252
  no shut
  exit`;

const R2_EDGE = `conf t
  int g0/0
  ip address 10.0.12.2 255.255.255.252
  no shut
  int g0/1
  ip address 10.2.2.1 255.255.255.0
  no shut
  exit`;

const TOPOLOGY_LINKS: [string, string][] = [
  ['R1 Gi0/0', 'SW1 Gi0/1'],
  ['PC1 Eth0', 'SW1 Gi0/2'],
  ['SRV1 Eth0', 'SW1 Gi0/3'],
  ['R1 Gi0/1', 'R2 Gi0/0'],
  ['R2 Gi0/1', 'SRV2 Eth0'],
];

function devices(r1: string, r2: string) {
  return [
    { hostname: 'R1', kind: 'router' as const, at: [200, 0] as [number, number], config: r1 },
    { hostname: 'R2', kind: 'router' as const, at: [500, 0] as [number, number], config: r2 },
    { hostname: 'SW1', kind: 'switch' as const, at: [200, 150] as [number, number] },
    { hostname: 'PC1', kind: 'pc' as const, at: [100, 300] as [number, number], ip: '192.168.1.10/24', gateway: '192.168.1.1' },
    { hostname: 'SRV1', kind: 'server' as const, at: [300, 300] as [number, number], ip: '192.168.1.100/24', gateway: '192.168.1.1' },
    { hostname: 'SRV2', kind: 'server' as const, at: [500, 200] as [number, number], ip: '10.2.2.100/24', gateway: '10.2.2.1' },
  ];
}

const ADDRESSING = [
  { device: 'R1', interface: 'Gi0/0', address: '192.168.1.1/24' },
  { device: 'R1', interface: 'Gi0/1', address: '10.0.12.1/30' },
  { device: 'R2', interface: 'Gi0/0', address: '10.0.12.2/30' },
  { device: 'R2', interface: 'Gi0/1', address: '10.2.2.1/24' },
  { device: 'PC1', interface: 'Eth0', address: '192.168.1.10/24', gateway: '192.168.1.1' },
  { device: 'SRV1', interface: 'Eth0', address: '192.168.1.100/24', gateway: '192.168.1.1', note: 'Inside web server' },
  { device: 'SRV2', interface: 'Eth0', address: '10.2.2.100/24', gateway: '10.2.2.1', note: 'Outside web server' },
];

/** Domain 1.0 blueprint 1.5 (TCP and UDP), and 5.6 for the ACL `established` keyword. */
export const tcpLabs: LabDefinition[] = [
  {
    id: 'tcp-handshake',
    title: 'Watch the TCP three-way handshake',
    domain: '1.0',
    blueprint: ['1.5'],
    kind: 'guided',
    difficulty: 1,
    summary: 'Open Telnet and web connections, capture them, and read the SYN, SYN-ACK, ACK and the FIN teardown.',
    briefing: `TCP is connection-oriented: before any data, the two ends agree on starting sequence numbers with a **three-way handshake**, and they close the connection with FINs.

1. Click the cable between **PC1 and SW1** to start a capture (or press **Capture**).
2. On PC1: \`curl http://10.2.2.100\`. In the capture, filter on \`tcp\`. You should see:
   - \`[SYN] Seq=0\` from PC1 to port 80, with its MSS and window
   - \`[SYN, ACK] Seq=0 Ack=1\` back from SRV2
   - \`[ACK] Seq=1 Ack=1\` from PC1: the connection is open
   - the HTTP request and reply, then \`[FIN, ACK]\` from each side and a last \`[ACK]\`
3. R1 does not accept Telnet yet. Give its VTY lines a password: \`line vty 0 4\`, \`password cisco\`, \`login\`, \`transport input telnet\`.
4. \`telnet 192.168.1.1\` from PC1 and log in. Each key you type is a \`Telnet Data\` segment. \`show tcp brief\` on R1 lists the connection as \`ESTAB\`; \`netstat\` on PC1 shows it as \`ESTABLISHED\`.
5. Try \`telnet 10.2.2.100\` from PC1: SRV2 has no Telnet server, so it answers the SYN with \`[RST, ACK]\` and PC1 reports the connection refused at once.`,
    addressing: ADDRESSING,
    topology: {
      devices: devices(`${R1_LAN}
        ip route 10.2.2.0 255.255.255.0 10.0.12.2
        end`, `${R2_EDGE}
        ip route 192.168.1.0 255.255.255.0 10.0.12.1
        end`),
      links: TOPOLOGY_LINKS,
    },
    objectives: [
      {
        text: 'PC1 can log in to R1 with Telnet',
        check: { type: 'remoteLogin', from: 'PC1', to: '192.168.1.1', protocol: 'telnet', password: 'cisco', expect: 'success' },
        hint: 'On R1: `line vty 0 4`, `password cisco`, `login`, `transport input telnet`.',
      },
      { text: 'PC1 opens a connection to the web server', check: { type: 'connect', from: 'PC1', to: '10.2.2.100', port: 80, expect: 'open' } },
      { text: 'SRV2 refuses Telnet with a reset', check: { type: 'connect', from: 'PC1', to: '10.2.2.100', port: 23, expect: 'blocked', how: 'refused' } },
      {
        text: 'The handshake',
        check: {
          type: 'quiz',
          question: 'What are the three segments of the TCP three-way handshake, in order?',
          options: ['SYN, ACK, FIN', 'SYN from the client, SYN-ACK from the server, ACK from the client', 'SYN-ACK, SYN, ACK', 'ACK, SYN, SYN-ACK'],
          answer: 1,
          explain: 'The client sends SYN with its initial sequence number, the server answers SYN-ACK with its own and acknowledges the client\'s, and the client ACKs the server\'s. Each SYN uses up one sequence number, which is why the first data byte is Seq=1.',
        },
      },
      {
        text: 'Closed port',
        check: {
          type: 'quiz',
          question: 'PC1 sends a SYN to a port where nothing is listening on a host that is up. What comes back?',
          options: ['Nothing: PC1 times out', 'A TCP segment with RST (and ACK) set, so the connection is refused at once', 'A SYN-ACK', 'An ICMP echo reply'],
          answer: 1,
          explain: 'A closed TCP port answers with a reset. Silence (and SYN retransmissions until a timeout) means the SYN or the answer is lost on the way: a routing problem or a filter that drops without telling.',
        },
      },
      {
        text: 'TCP or UDP',
        check: {
          type: 'quiz',
          question: 'Which statement about TCP and UDP is true?',
          options: [
            'UDP sets up a session before sending data',
            'TCP numbers and acknowledges every byte and retransmits what is lost; UDP sends datagrams with no handshake, acknowledgment or retransmission',
            'TCP is faster than UDP because of the handshake',
            'Both use a three-way handshake',
          ],
          answer: 1,
          explain: 'TCP is connection-oriented and reliable (sequence numbers, ACKs, windowing, retransmission). UDP is connectionless and best effort, which suits DNS queries, voice and video, and TFTP (which adds its own simple ACKs).',
        },
      },
    ],
    solution: {
      R1: `enable
        conf t
        line vty 0 4
        password cisco
        login
        transport input telnet
        end`,
      PC1: 'curl http://10.2.2.100',
    },
    debrief: 'A capture shows the life of every TCP connection: SYN, SYN-ACK, ACK to open; data with sequence and acknowledgment numbers; FIN or RST to close. A RST answer means the host is up but nothing listens on that port; no answer at all means the packets are lost on the way.',
  },
  {
    id: 'acl-established',
    title: 'Allow return traffic with the established keyword',
    domain: '5.0',
    blueprint: ['5.6', '1.5'],
    kind: 'guided',
    difficulty: 2,
    summary: 'Filter traffic from outside so inside hosts can open TCP connections out, but outside hosts cannot open connections in.',
    briefing: `R1 connects the LAN to the outside (R2 and the web server SRV2). Right now SRV2 can open connections to the inside server SRV1, which is not allowed. Inside hosts must still be able to browse outside.

Blocking everything from outside would also block the replies to PC1's connections. The answer is the \`established\` keyword: it matches TCP segments with ACK or RST set, which is every segment of a connection **except the opening SYN**. A SYN from outside is denied; the SYN-ACK and everything after it, in connections the inside opened, are permitted.

1. On R1: \`access-list 110 permit tcp any 192.168.1.0 0.0.0.255 established\`
2. Let pings come back too: \`access-list 110 permit icmp any 192.168.1.0 0.0.0.255 echo-reply\`
3. Apply it inbound on the outside interface: \`int g0/1\`, \`ip access-group 110 in\`.
4. Test: \`curl http://10.2.2.100\` from PC1 works. From SRV2, \`curl http://192.168.1.100\` fails. \`show access-lists\` counts the matches.`,
    addressing: ADDRESSING,
    topology: {
      devices: devices(`${R1_LAN}
        ip route 10.2.2.0 255.255.255.0 10.0.12.2
        end`, `${R2_EDGE}
        ip route 192.168.1.0 255.255.255.0 10.0.12.1
        end`),
      links: TOPOLOGY_LINKS,
    },
    objectives: [
      { text: 'An ACL filters traffic coming in from outside', check: { type: 'accessGroup', device: 'R1', interface: 'Gi0/1', direction: 'in' }, hint: '`int g0/1`, `ip access-group 110 in`.' },
      { text: 'SRV2 cannot open a connection to SRV1', check: { type: 'connect', from: 'SRV2', to: '192.168.1.100', port: 80, expect: 'blocked' } },
      { text: 'PC1 can still open a connection to SRV2', check: { type: 'connect', from: 'PC1', to: '10.2.2.100', port: 80, expect: 'open' }, hint: 'The SYN-ACK from SRV2 must match a permit: `permit tcp any 192.168.1.0 0.0.0.255 established`.' },
      { text: 'PC1 can still ping SRV2', check: { type: 'ping', from: 'PC1', to: '10.2.2.100', expect: 'success' }, hint: 'Echo replies come back through the same ACL: permit `icmp ... echo-reply`.' },
      {
        text: 'What established matches',
        check: {
          type: 'quiz',
          question: 'Which segments does `permit tcp any any established` match?',
          options: ['Only the first SYN', 'Every TCP segment with the ACK or RST bit set: everything except the SYN that opens a connection', 'Only segments of connections the router itself opened', 'UDP replies'],
          answer: 1,
          explain: 'established only looks at the TCP flags: it is not stateful. It stops connections being opened from outside because the opening SYN is the only segment without ACK, while replies to connections opened from inside always have ACK set.',
        },
      },
    ],
    solution: {
      R1: `enable
        conf t
        access-list 110 permit tcp any 192.168.1.0 0.0.0.255 established
        access-list 110 permit icmp any 192.168.1.0 0.0.0.255 echo-reply
        int g0/1
        ip access-group 110 in
        end`,
    },
    debrief: 'The established keyword is the classic stateless way to allow only return TCP traffic in. It does not help with UDP or ICMP (each needs its own reply rule), and it can be fooled by a crafted segment with ACK set, which is why firewalls and reflexive ACLs track real connection state.',
  },
  {
    id: 'tcp-timeout-troubleshoot',
    title: 'Why does the connection time out?',
    domain: '1.0',
    blueprint: ['1.5', '3.3'],
    kind: 'troubleshoot',
    difficulty: 2,
    summary: 'PC1 waits and waits for the web server, then gives up. Use the capture to find where the handshake stops, and fix it.',
    briefing: `Users on PC1 say the web server SRV2 (10.2.2.100) "just hangs": \`curl http://10.2.2.100\` waits about 21 seconds and then fails. Ping fails too.

A connection that is **refused** comes back at once (a RST: the host is up, the port is closed). One that is **unreachable** comes back at once too (an ICMP error from a router). A connection that **times out** means nothing came back at all: the SYN, or the answer to it, was lost on the way.

1. Capture on the PC1 cable and run the curl again. How many SYNs does PC1 send, and how far apart? Did any SYN-ACK arrive?
2. Capture on the cable between **R2 and SRV2**. Does SRV2 receive the SYN? Does it answer?
3. Follow the SYN-ACK: where would R2 send a packet for 192.168.1.10? \`show ip route\` on R2.
4. Fix it, and check that PC1's connection opens.`,
    addressing: ADDRESSING,
    topology: {
      devices: devices(`${R1_LAN}
        ip route 10.2.2.0 255.255.255.0 10.0.12.2
        end`, `${R2_EDGE}
        int g0/1
        no ip unreachables
        end`),
      links: TOPOLOGY_LINKS,
    },
    objectives: [
      { text: 'PC1 opens a connection to the web server', check: { type: 'connect', from: 'PC1', to: '10.2.2.100', port: 80, expect: 'open' }, hint: 'R2 needs a route back to 192.168.1.0/24, via 10.0.12.1.' },
      { text: 'R2 has a route back to the LAN', check: { type: 'route', device: 'R2', network: '192.168.1.0', prefix: 24 } },
      {
        text: 'Reading the symptoms',
        check: {
          type: 'quiz',
          question: 'PC1 sends a SYN, then the same SYN again 3 s and 6 s later, and gives up after 21 s. On the server\'s side the SYN arrives and a SYN-ACK leaves. What is wrong?',
          options: [
            'The server has no web server running',
            'The SYN-ACK is lost on the way back: a return route is missing (or a filter drops it)',
            'PC1 has the wrong default gateway',
            'The TCP window is too small',
          ],
          answer: 1,
          explain: 'The SYN made it, so the path towards the server works. With nothing listening, the server would have answered RST and the connection would have been refused at once. The answer was lost on the way back, so check the return path.',
        },
      },
      {
        text: 'Retransmission',
        check: {
          type: 'quiz',
          question: 'Why does PC1 send the SYN more than once?',
          options: [
            'To speed the connection up',
            'TCP retransmits a segment that is not acknowledged in time, doubling the wait each time, until it gives up',
            'Each SYN opens a separate connection',
            'Because UDP was tried first',
          ],
          answer: 1,
          explain: 'TCP is reliable: an unacknowledged segment is resent after a retransmission timeout, which doubles each time (exponential back-off). Windows tries the SYN three times over 21 s; Linux six more times over about two minutes; IOS until `ip tcp synwait-time` (30 s).',
        },
      },
    ],
    solution: {
      R2: `enable
        conf t
        ip route 192.168.1.0 255.255.255.0 10.0.12.1
        end`,
    },
    debrief: 'Refused (RST), unreachable (ICMP) and timed out (silence) point to different faults. A timeout is the hardest to read from the client alone: capture along the path to see how far the SYN and the SYN-ACK get. Routers with `no ip unreachables` drop silently, which turns an unreachable into a timeout.',
  },
];
