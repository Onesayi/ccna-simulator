import { BROADCAST_MAC } from '../core/addressing';
import type { DnsMessage, DnsRecord, Frame, IpPacket, Packet, TcpData, TcpFlags, TcpPacket, UdpPacket } from '../core/frames';
import { payloadLength } from '../core/tcp';
import { dscpName } from '../services/dscp';

/** One row of the capture list, Wireshark style. */
export interface FrameSummary {
  protocol: string;
  source: string;
  destination: string;
  info: string;
}

/** One layer of the packet detail tree: a heading and its fields. */
export interface Layer {
  title: string;
  fields: [string, string][];
}

/** The protocol name shown in the capture list, and matched by a bare filter word. */
export function protocolOf(p: Packet): string {
  switch (p.kind) {
    case 'arp':
      return 'ARP';
    case 'icmp':
      return 'ICMP';
    case 'tcp':
      if (p.data) return APP_PROTOCOL[p.data.app];
      return p.tacacs ? 'TACACS+' : p.transfer ? (p.transfer.protocol === 'ftp' ? 'FTP' : 'SSHv2') : 'TCP';
    case 'udp':
      return p.dns ? 'DNS' : p.dhcp ? 'DHCP' : p.hsrp ? 'HSRP' : p.glbp ? 'GLBP' : p.tftp ? 'TFTP' : p.ntp ? 'NTP' : p.radius ? 'RADIUS' : p.snmp ? 'SNMP' : p.capwap ? (p.capwap.type === 'data' ? 'CAPWAP-Data' : 'CAPWAP') : 'UDP';
    case 'ospf':
      return 'OSPF';
    case 'vrrp':
      return 'VRRP';
    case 'icmpv6':
      return 'ICMPv6';
    case 'bpdu':
      return 'STP';
    case 'lacp':
      return 'LACP';
    case 'pagp':
      return 'PAgP';
    case 'cdp':
      return 'CDP';
    case 'lldp':
      return 'LLDP';
    case 'dot11':
      return p.subtype === 'eapol-key' || p.subtype === 'eap' ? 'EAPOL' : '802.11';
  }
}

const APP_PROTOCOL: Record<TcpData['app'], string> = { telnet: 'TELNET', ssh: 'SSHv2', http: 'HTTP', https: 'TLSv1.2' };

/** Flag names as Wireshark lists them, and the flags byte. */
const TCP_FLAGS: Record<TcpFlags, [string, number]> = {
  syn: ['SYN', 0x002],
  'syn-ack': ['SYN, ACK', 0x012],
  ack: ['ACK', 0x010],
  psh: ['PSH, ACK', 0x018],
  fin: ['FIN, ACK', 0x011],
  rst: ['RST', 0x004],
  'rst-ack': ['RST, ACK', 0x014],
};

/** "49152 → 23 [SYN] Seq=0 Win=64240 Len=0 MSS=1460", as Wireshark's info column. */
function tcpInfo(p: TcpPacket): string {
  const parts = [`${p.srcPort} → ${p.dstPort} [${TCP_FLAGS[p.flags][0]}]`];
  if (p.seq !== undefined) parts.push(`Seq=${p.seq}`);
  if (p.ack !== undefined) parts.push(`Ack=${p.ack}`);
  if (p.window !== undefined) parts.push(`Win=${p.window}`);
  if (p.seq !== undefined) parts.push(`Len=${payloadLength(p)}`);
  if (p.mss !== undefined) parts.push(`MSS=${p.mss}`);
  return parts.join(' ');
}

/** The info column for a segment carrying application data. */
function appInfo(p: TcpPacket, d: TcpData): string {
  const toServer = p.dstPort < p.srcPort;
  switch (d.app) {
    case 'telnet':
      return `Telnet Data: ${printable(d.text) || '(Enter)'}`;
    case 'ssh':
      return `${toServer ? 'Client' : 'Server'}: Encrypted packet (len=${d.text.length + 36})`;
    case 'http':
      return d.text.split('\r\n')[0]!;
    case 'https':
      return 'Application Data';
  }
}

/** Text as one line: control characters shown the way Wireshark escapes them. */
function printable(text: string): string {
  const shown = text.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
  return shown.length > 60 ? `${shown.slice(0, 57)}...` : shown;
}

const DOT11_NAMES: Record<string, string> = {
  auth: 'Authentication',
  'assoc-request': 'Association Request',
  'assoc-response': 'Association Response',
  deauth: 'Deauthentication',
};

const RADIUS_NAMES: Record<string, string> = {
  'access-request': 'Access-Request',
  'access-accept': 'Access-Accept',
  'access-reject': 'Access-Reject',
  'accounting-request': 'Accounting-Request',
  'accounting-response': 'Accounting-Response',
};

const SNMP_PDUS: Record<string, string> = {
  get: 'get-request',
  getnext: 'get-next-request',
  set: 'set-request',
  response: 'get-response',
  trap: 'snmpV2-trap',
  report: 'report',
};

function capitalised(s: string): string {
  return `${s[0]!.toUpperCase()}${s.slice(1)}`;
}

function snmpInfo(m: NonNullable<UdpPacket['snmp']>): string {
  if (m.version === '3' && m.level === 'authPriv') return `encryptedPDU: privKey Unknown`;
  const oids = m.varbinds.map((v) => v.oid).join(' ');
  return `${SNMP_PDUS[m.pdu]} ${oids}`.trim();
}

const ICMP_NAMES: Record<string, string> = {
  'echo-request': 'Echo (ping) request',
  'echo-reply': 'Echo (ping) reply',
  'time-exceeded': 'Time-to-live exceeded',
  unreachable: 'Destination unreachable',
};

const ICMPV6_NAMES: Record<string, string> = {
  ...ICMP_NAMES,
  ns: 'Neighbor Solicitation',
  na: 'Neighbor Advertisement',
  rs: 'Router Solicitation',
  ra: 'Router Advertisement',
};

function isIp(p: Packet): p is IpPacket {
  return p.kind === 'icmp' || p.kind === 'tcp' || p.kind === 'udp' || p.kind === 'ospf' || p.kind === 'vrrp';
}

/** FTP sends its login and commands in clear text; SCP and SFTP ride inside SSH, so nothing shows. */
function transferInfo(p: TcpPacket): string {
  const t = p.transfer!;
  if (t.protocol !== 'ftp') return `${p.dstPort === 22 ? 'Client' : 'Server'}: Encrypted packet (${t.protocol.toUpperCase()} over SSH)`;
  if (t.op === 'reply') return t.status === 'ok' ? 'Response: 226 Transfer complete' : t.status === 'login-failed' ? 'Response: 530 Login incorrect.' : 'Response: 550 Failed to open file.';
  return `Request: USER ${t.username ?? 'anonymous'} | PASS ${t.password ?? ''} | ${t.op === 'put' ? 'STOR' : 'RETR'} ${t.file}`;
}

function tftpInfo(t: NonNullable<UdpPacket['tftp']>): string {
  if (t.op === 'rrq') return `Read Request, File: ${t.file}, Transfer type: octet`;
  if (t.op === 'wrq') return `Write Request, File: ${t.file}, Transfer type: octet`;
  if (t.op === 'data') return 'Data Packet, Block: 1 (last)';
  if (t.op === 'ack') return 'Acknowledgement, Block: 1';
  return `Error Code, Message: ${t.error}`;
}

const RCODE_INFO: Record<string, string> = { NXDOMAIN: 'No such name', SERVFAIL: 'Server failure', REFUSED: 'Refused' };

function dnsRdata(r: DnsRecord): string {
  if (r.type === 'MX') return `MX ${r.preference} ${r.data}`;
  return `${r.type} ${r.data}`;
}

/** "Standard query 0x1a2b A www.ccna.lab", and for responses the rcode and answers, as Wireshark shows them. */
function dnsInfo(d: DnsMessage): string {
  const id = `0x${d.id.toString(16).padStart(4, '0')}`;
  if (!d.response) return `Standard query ${id} ${d.qtype} ${d.name}`;
  const rcode = d.rcode && d.rcode !== 'NOERROR' ? ` ${RCODE_INFO[d.rcode]}` : '';
  const answers = (d.answers ?? []).map(dnsRdata).join(' ');
  return `Standard query response ${id}${rcode} ${d.qtype} ${d.name}${answers ? ` ${answers}` : ''}`;
}

function dnsLayer(d: DnsMessage): Layer {
  const flags = [d.response ? 'Standard query response' : 'Standard query', d.rd ? 'recursion desired' : '', d.response && d.aa ? 'authoritative' : '', d.response && d.ra ? 'recursion available' : '', d.response ? (d.rcode === 'NOERROR' || !d.rcode ? 'No error' : RCODE_INFO[d.rcode]!) : '']
    .filter(Boolean)
    .join(', ');
  const fields: [string, string][] = [
    ['Transaction ID', `0x${d.id.toString(16).padStart(4, '0')}`],
    ['Flags', flags],
    ['Query', `${d.name}: type ${d.qtype}, class IN`],
  ];
  for (const [section, records] of [['Answer', d.answers], ['Authority', d.authority], ['Additional', d.additional]] as const) {
    for (const r of records ?? []) fields.push([section, `${r.name}: type ${r.type}, class IN, ${r.type === 'SOA' ? `mname ${r.data}` : dnsRdata(r).slice(r.type.length + 1)}`]);
  }
  return { title: `Domain Name System (${d.response ? 'response' : 'query'})`, fields };
}

function info(p: Packet): string {
  switch (p.kind) {
    case 'arp':
      if (p.op === 'request') return `Who has ${p.targetIp}? Tell ${p.senderIp}`;
      return p.senderIp === p.targetIp ? `Gratuitous ARP for ${p.senderIp} (Reply)` : `${p.senderIp} is at ${p.senderMac}`;
    case 'icmp':
      return `${ICMP_NAMES[p.type]}  id=${p.id}, seq=${p.seq}, ttl=${p.ttl}`;
    case 'tcp':
      if (p.transfer) return transferInfo(p);
      if (p.tacacs) return `TACACS+ ${p.tacacs.type === 'authen' ? 'Authentication' : p.tacacs.type === 'author' ? 'Authorization' : 'Accounting'} ${p.dstPort === 49 ? 'Request' : 'Reply'} (body encrypted)`;
      if (p.data) return appInfo(p, p.data);
      return tcpInfo(p);
    case 'udp': {
      if (p.dns) return dnsInfo(p.dns);
      if (p.radius) return `${RADIUS_NAMES[p.radius.code]} id=${p.radius.id}${p.radius.username ? `, User-Name ${p.radius.username}` : ''}`;
      if (p.snmp) return snmpInfo(p.snmp);
      if (p.capwap) {
        const c = p.capwap;
        if (c.type === 'data') return c.inner ? `CAPWAP-Data (${summarize(c.inner).protocol}: ${summarize(c.inner).info})` : 'CAPWAP-Data keep-alive';
        return `CAPWAP-Control - ${c.type.split('-').map(capitalised).join(' ')}${c.apName ? ` (${c.apName})` : ''}`;
      }
      if (p.dhcp) return `DHCP ${p.dhcp.op[0]!.toUpperCase()}${p.dhcp.op.slice(1)}  - Transaction ID 0x${p.dhcp.xid.toString(16)}`;
      if (p.tftp) return tftpInfo(p.tftp);
      if (p.glbp) return `Hello, group ${p.glbp.group}, priority ${p.glbp.priority}${p.glbp.forwarders ? `, ${p.glbp.forwarders.length} forwarders` : ''}`;
      if (p.hsrp) return `Hello (state ${p.hsrp.state[0]!.toUpperCase()}${p.hsrp.state.slice(1)}), group ${p.hsrp.group}, priority ${p.hsrp.priority}`;
      if (p.ntp) return `NTP Version 4, ${p.ntp.mode}`;
      return `${p.srcPort} → ${p.dstPort}`;
    }
    case 'ospf':
      return p.ospf.type === 'hello' ? 'Hello Packet' : p.ospf.type === 'dbd' ? 'DB Description' : 'LS Update';
    case 'vrrp':
      return `Announcement (v2), VRID ${p.vrrp.group}, Prio ${p.vrrp.priority}, Addr ${p.vrrp.vip}`;
    case 'icmpv6':
      return p.target ? `${ICMPV6_NAMES[p.type]} for ${p.target}` : `${ICMPV6_NAMES[p.type]}`;
    case 'bpdu':
      return `RST. Root = ${p.root.priority}/${p.root.mac}  Cost = ${p.rootCost}  Port = 0x${(p.portId.priority * 256 + p.portId.number).toString(16)}`;
    case 'lacp':
    case 'pagp':
      return `${p.mode}, group ${p.group}`;
    case 'cdp':
    case 'lldp':
      return `Device ID: ${p.deviceId}  Port ID: ${p.portId}`;
    case 'dot11':
      if (p.subtype === 'eapol-key') return `Key (Message ${p.message} of 4)`;
      if (p.subtype === 'eap') return `EAP ${p.eap === 'request-identity' ? 'Request, Identity' : p.eap === 'response-identity' ? `Response, Identity (${p.identity})` : p.eap === 'credentials' ? 'Response, Protected EAP (PEAP)' : capitalised(p.eap ?? '')}`;
      return `${DOT11_NAMES[p.subtype]}${p.algorithm === 'sae' ? ' (SAE)' : ''}${p.ssid ? `, SSID "${p.ssid}"` : ''}${p.status ? `, status ${p.status}` : ''}${p.reason ? `, reason: ${p.reason}` : ''}`;
  }
}

export function summarize(frame: Frame): FrameSummary {
  const p = frame.payload;
  const protocol = protocolOf(p);
  if (isIp(p) || p.kind === 'icmpv6') return { protocol, source: p.src, destination: p.dst, info: info(p) };
  const destination = frame.dst === BROADCAST_MAC ? 'Broadcast' : frame.dst;
  return { protocol, source: frame.src, destination, info: info(p) };
}

/** The layered detail view of a frame, outermost header first. */
export function dissect(frame: Frame): Layer[] {
  const p = frame.payload;
  const layers: Layer[] = [];
  const ethertype = p.kind === 'arp' ? 'ARP (0x0806)' : p.kind === 'icmpv6' ? 'IPv6 (0x86dd)' : isIp(p) ? 'IPv4 (0x0800)' : p.kind === 'dot11' && p.subtype.startsWith('ea') ? '802.1X Authentication (0x888e)' : 'none (802.3 with LLC)';
  layers.push({
    title: `Ethernet II, Src: ${frame.src}, Dst: ${frame.dst}`,
    fields: [
      ['Destination', frame.dst === BROADCAST_MAC ? `${frame.dst} (Broadcast)` : frame.dst],
      ['Source', frame.src],
      ['Type', frame.vlan !== undefined ? '802.1Q Virtual LAN (0x8100)' : ethertype],
    ],
  });
  if (frame.vlan !== undefined) layers.push({ title: `802.1Q Virtual LAN, ID: ${frame.vlan}`, fields: [['VLAN ID', String(frame.vlan)], ['Type', ethertype]] });

  switch (p.kind) {
    case 'arp':
      layers.push({
        title: `Address Resolution Protocol (${p.op})`,
        fields: [
          ['Opcode', p.op === 'request' ? 'request (1)' : 'reply (2)'],
          ['Sender MAC address', p.senderMac],
          ['Sender IP address', p.senderIp],
          ['Target MAC address', p.targetMac],
          ['Target IP address', p.targetIp],
        ],
      });
      break;
    case 'icmpv6':
      layers.push({ title: `Internet Protocol Version 6, Src: ${p.src}, Dst: ${p.dst}`, fields: [['Hop Limit', String(p.hopLimit)], ['Next Header', 'ICMPv6 (58)']] });
      layers.push({
        title: 'Internet Control Message Protocol v6',
        fields: [['Type', ICMPV6_NAMES[p.type]!], ...(p.target ? [['Target Address', p.target] as [string, string]] : []), ...(p.prefixes ?? []).map((x) => ['Prefix', `${x.prefix}/${x.length}`] as [string, string])],
      });
      break;
    case 'bpdu':
      layers.push({
        title: 'Spanning Tree Protocol',
        fields: [
          ['Protocol', 'Rapid Spanning Tree (PVST+)'],
          ['VLAN', String(p.vlan)],
          ['Root Identifier', `${p.root.priority} / ${p.root.mac}`],
          ['Root Path Cost', String(p.rootCost)],
          ['Bridge Identifier', `${p.bridge.priority} / ${p.bridge.mac}`],
          ['Port identifier', `${p.portId.priority}.${p.portId.number}`],
          ['Message Age', String(p.messageAge)],
        ],
      });
      break;
    case 'lacp':
    case 'pagp':
      layers.push({ title: p.kind === 'lacp' ? 'Link Aggregation Control Protocol' : 'Port Aggregation Protocol', fields: [['Mode', p.mode], ['System', p.system], ['Group', String(p.group)]] });
      break;
    case 'cdp':
    case 'lldp':
      layers.push({
        title: p.kind === 'cdp' ? 'Cisco Discovery Protocol' : 'Link Layer Discovery Protocol',
        fields: [
          ['Device ID', p.deviceId],
          ['Port ID', p.portId],
          ['Platform', p.platform],
          ['Capabilities', p.capabilities.join(' ')],
          ...(p.address ? [['Management Address', p.address] as [string, string]] : []),
          ...(p.nativeVlan !== undefined ? [['Native VLAN', String(p.nativeVlan)] as [string, string]] : []),
          ['Holdtime', `${p.holdtime} sec`],
        ],
      });
      break;
    case 'dot11':
      layers.push({
        title: p.subtype === 'eapol-key' || p.subtype === 'eap' ? '802.1X Authentication' : 'IEEE 802.11 Wireless Management',
        fields: [
          ['Type', info(p)],
          ...(p.ssid ? [['SSID', p.ssid] as [string, string]] : []),
          ...(p.akm ? [['AKM suite', p.akm === 'none' ? 'none (open)' : p.akm === 'psk' ? 'PSK (WPA2-Personal)' : p.akm === 'sae' ? 'SAE (WPA3-Personal)' : '802.1X (Enterprise)'] as [string, string]] : []),
          ...(p.mic ? [['Key MIC', p.mic] as [string, string]] : []),
          ...(p.identity ? [['Identity', p.identity] as [string, string]] : []),
          ...(p.eap === 'credentials' ? [['Data', 'TLS tunnel (inner credentials encrypted)'] as [string, string]] : []),
        ],
      });
      break;
    default: {
      const proto = p.kind === 'icmp' ? 'ICMP (1)' : p.kind === 'tcp' ? 'TCP (6)' : p.kind === 'udp' ? 'UDP (17)' : p.kind === 'vrrp' ? 'VRRP (112)' : 'OSPF (89)';
      const dscp = p.dscp ?? 0;
      const ds = `0x${(dscp << 2).toString(16).padStart(2, '0')} (DSCP: ${dscp ? dscpName(dscp).toUpperCase() : 'CS0'}, ECN: Not-ECT)`;
      layers.push({ title: `Internet Protocol Version 4, Src: ${p.src}, Dst: ${p.dst}`, fields: [['Differentiated Services Field', ds], ['Time to Live', String(p.ttl)], ['Protocol', proto], ['Source Address', p.src], ['Destination Address', p.dst]] });
      layers.push(...transport(p));
    }
  }
  return layers;
}

function transport(p: IpPacket): Layer[] {
  switch (p.kind) {
    case 'icmp':
      return [{ title: 'Internet Control Message Protocol', fields: [['Type', ICMP_NAMES[p.type]!], ['Identifier', String(p.id)], ['Sequence Number', String(p.seq)]] }];
    case 'tcp': {
      const [names, bits] = TCP_FLAGS[p.flags];
      const fields: [string, string][] = [['Source Port', String(p.srcPort)], ['Destination Port', String(p.dstPort)]];
      if (p.seq !== undefined) fields.push(['Sequence Number', `${p.seq}    (relative sequence number)`], ['TCP Segment Len', String(payloadLength(p))]);
      if (p.ack !== undefined) fields.push(['Acknowledgment Number', `${p.ack}    (relative ack number)`]);
      fields.push(['Flags', `0x${bits.toString(16).padStart(3, '0')} (${names})`]);
      if (p.window !== undefined) fields.push(['Window', String(p.window)]);
      if (p.mss !== undefined) fields.push(['Options', `Maximum segment size: ${p.mss} bytes`]);
      const title = `Transmission Control Protocol, Src Port: ${p.srcPort}, Dst Port: ${p.dstPort}${p.seq !== undefined ? `, Seq: ${p.seq}` : ''}${p.ack !== undefined ? `, Ack: ${p.ack}` : ''}, Len: ${payloadLength(p)}`;
      const layers: Layer[] = [{ title, fields }];
      const d = p.data;
      if (d?.app === 'telnet') layers.push({ title: 'Telnet', fields: d.text.split(/(?<=\n)/).map((line): [string, string] => ['Data', printable(line)]) });
      else if (d?.app === 'ssh') layers.push({ title: 'SSH Protocol', fields: [['Packet Length', String(d.text.length + 32)], ['Encrypted Packet', '(contents hidden by encryption)']] });
      else if (d?.app === 'http') layers.push({ title: 'Hypertext Transfer Protocol', fields: d.text.split('\r\n').filter(Boolean).map((line): [string, string] => ['', printable(line)]) });
      else if (d?.app === 'https') layers.push({ title: 'Transport Layer Security', fields: [['Content Type', 'Application Data (23)'], ['Encrypted Application Data', `(${d.text.length} bytes hidden by encryption)`]] });
      if (p.transfer?.protocol === 'ftp') layers.push({ title: 'File Transfer Protocol (FTP)', fields: [['Request/Response', transferInfo(p)], ...(p.transfer.data !== undefined ? [['Data', `${p.transfer.data.length} bytes (clear text)`] as [string, string]] : [])] });
      else if (p.transfer) layers.push({ title: 'SSH Protocol', fields: [['Protocol', 'SSH-2.0'], ['Encrypted Packet', `(${p.transfer.protocol.toUpperCase()} session hidden by encryption)`]] });
      if (p.tacacs) layers.push({ title: 'TACACS+', fields: [['Packet type', p.tacacs.type === 'authen' ? 'Authentication (1)' : p.tacacs.type === 'author' ? 'Authorization (2)' : 'Accounting (3)'], ['Session ID', String(p.tacacs.session)], ['Flags', 'Encrypted payload'], ['Encrypted Reply/Request', '(entire body hidden by the shared key)']] });
      return layers;
    }
    case 'ospf': {
      const o = p.ospf;
      const fields: [string, string][] = [['Message Type', info(p)], ['Source OSPF Router', o.routerId], ['Area ID', String(o.area)]];
      if (o.type === 'hello') fields.push(['Hello Interval', `${o.helloInterval} sec`], ['Dead Interval', `${o.deadInterval} sec`], ['Router Priority', String(o.priority)], ['Designated Router', o.dr], ['Backup Designated Router', o.bdr]);
      else fields.push(['LSAs', String(o.lsas.length)]);
      return [{ title: 'Open Shortest Path First', fields }];
    }
    case 'vrrp':
      return [{ title: 'Virtual Router Redundancy Protocol', fields: [['Version', '2'], ['Packet type', 'Advertisement (1)'], ['Virtual Rtr ID', String(p.vrrp.group)], ['Priority', `${p.vrrp.priority}${p.vrrp.priority === 255 ? ' (Current Master, IP address owner)' : ''}`], ['Adver Int', String(p.vrrp.interval)], ['IP Address', p.vrrp.vip]] }];
    case 'udp': {
      const layers: Layer[] = [{ title: `User Datagram Protocol, Src Port: ${p.srcPort}, Dst Port: ${p.dstPort}`, fields: [['Source Port', String(p.srcPort)], ['Destination Port', String(p.dstPort)]] }];
      if (p.dhcp) {
        const d = p.dhcp;
        const opt = (name: string, v: string | number | undefined): [string, string][] => (v === undefined ? [] : [[name, String(v)]]);
        layers.push({
          title: `Dynamic Host Configuration Protocol (${d.op})`,
          fields: [
            ['Message type', d.op],
            ['Transaction ID', `0x${d.xid.toString(16)}`],
            ['Client MAC address', d.chaddr],
            ...opt('Your (client) IP address', d.yiaddr),
            ...opt('Relay agent IP address', d.giaddr),
            ...opt('DHCP Server Identifier', d.serverId),
            ...opt('Requested IP Address', d.requested),
            ...opt('Router', d.router),
            ...opt('Domain Name Server', d.dns),
            ...(d.option82 ? [['Relay Agent Information (82)', `circuit-id ${d.option82.circuitId}, remote-id ${d.option82.remoteId}`] as [string, string]] : []),
          ],
        });
      }
      if (p.dns) layers.push(dnsLayer(p.dns));
      if (p.hsrp) layers.push({ title: 'Cisco Hot Standby Router Protocol', fields: [['Version', String(p.hsrp.version)], ['Group', String(p.hsrp.group)], ['State', p.hsrp.state], ['Priority', String(p.hsrp.priority)], ...(p.hsrp.vip ? [['Virtual IP Address', p.hsrp.vip] as [string, string]] : [])] });
      if (p.glbp) {
        const g = p.glbp;
        const fields: [string, string][] = [['Group', String(g.group)], ['State', g.state], ['Priority', String(g.priority)], ['Weighting', String(g.weighting)]];
        if (g.vip) fields.push(['Virtual IPv4', g.vip]);
        for (const f of g.forwarders ?? []) fields.push([`Forwarder ${f.number}`, `owner ${f.owner}${f.owner === f.primary ? '' : ` (primary ${f.primary})`}`]);
        layers.push({ title: 'Gateway Load Balancing Protocol', fields });
      }
      if (p.tftp) layers.push({ title: 'Trivial File Transfer Protocol', fields: [['Opcode', tftpInfo(p.tftp)], ['Source File', p.tftp.file], ...(p.tftp.data !== undefined ? [['Data', `${p.tftp.data.length} bytes`] as [string, string]] : [])] });
      if (p.ntp) layers.push({ title: 'Network Time Protocol', fields: [['Mode', p.ntp.mode], ...(p.ntp.stratum !== undefined ? [['Stratum', String(p.ntp.stratum)] as [string, string]] : [])] });
      if (p.radius) {
        const r = p.radius;
        const opt = (name: string, v: string | number | undefined): [string, string][] => (v === undefined ? [] : [[name, String(v)]]);
        layers.push({
          title: 'RADIUS Protocol',
          fields: [
            ['Code', RADIUS_NAMES[r.code]!],
            ['Packet identifier', String(r.id)],
            ...opt('User-Name', r.username),
            ...(r.password !== undefined ? [['User-Password', '(encrypted with the shared secret)'] as [string, string]] : []),
            ...opt('NAS-Port-Type', r.portType),
            ...opt('Acct-Status-Type', r.record && capitalised(r.record)),
            ...opt('Cisco-AVPair', r.privilege !== undefined ? `shell:priv-lvl=${r.privilege}` : undefined),
          ],
        });
      }
      if (p.snmp) {
        const m = p.snmp;
        const fields: [string, string][] = [['version', m.version === '1' ? 'version-1 (0)' : m.version === '2c' ? 'v2c (1)' : 'v3 (3)']];
        if (m.community !== undefined) fields.push(['community', m.community]);
        if (m.user !== undefined) fields.push(['msgUserName', m.user], ['msgFlags', m.level ?? 'noAuthNoPriv']);
        if (m.version === '3' && m.level === 'authPriv') fields.push(['encryptedPDU', '(scoped PDU encrypted with the privacy key)']);
        else {
          fields.push(['data', SNMP_PDUS[m.pdu]!], ['request-id', String(m.requestId)]);
          if (m.error && m.error !== 'noError') fields.push(['error-status', m.error]);
          if (m.report) fields.push(['report', m.report]);
          for (const v of m.varbinds) fields.push([v.oid, v.value === undefined ? 'Value (Null)' : `${v.type}: ${v.value}`]);
        }
        layers.push({ title: 'Simple Network Management Protocol', fields });
      }
      if (p.capwap) {
        const c = p.capwap;
        const fields: [string, string][] = [['Type', c.type === 'data' ? 'Data (UDP 5247)' : `${c.type} (UDP 5246)`]];
        if (c.apName) fields.push(['AP Name', c.apName]);
        if (c.wlcName) fields.push(['AC Name', c.wlcName]);
        if (c.wlcIp) fields.push(['AC IPv4 Address', c.wlcIp]);
        if (c.client) fields.push(['Wireless client', c.client]);
        if (c.wlans) fields.push(['WLANs', c.wlans.map((w) => `${w.id}:${w.ssid}`).join(', ') || 'none']);
        if (c.channels) fields.push(['Channels', `2.4 GHz ${c.channels[0]}, 5 GHz ${c.channels[1]}`]);
        layers.push({ title: `Control And Provisioning of Wireless Access Points - ${c.type === 'data' ? 'Data' : 'Control'}`, fields });
        if (c.inner) layers.push(...dissect(c.inner).map((l) => ({ ...l, title: `[tunneled] ${l.title}` })));
      }
      return layers;
    }
  }
}
