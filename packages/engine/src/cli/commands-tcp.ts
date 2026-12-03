import { IOS_STATE, LINUX_STATE, WINDOWS_STATE, type Tcb } from '../core/tcp';
import type { IpDevice } from '../devices/ip-device';
import { EXEC, IF_MODES, iface, int, requireIos, requireIp, type Command } from './common';

/**
 * TCP on IOS: `show tcp brief`, the SYN wait time, and `ip unreachables`, plus the connection
 * tables PCs (`netstat -an`) and Linux servers (`ss -tan`) show.
 */

/** Listening sockets as (port) on every address, oldest connections after them. */
function listeners(d: IpDevice): number[] {
  return [...new Set(d.tcpListening)].sort((a, b) => a - b);
}

/** `show tcp brief [all]`: one line per connection; `all` adds the listening ports. */
export function showTcpBrief(d: IpDevice, all: boolean): string {
  const rows = d.tcp.list().map((t) => [t.id.toString(16).toUpperCase().padStart(8, '0'), `${t.local}.${t.localPort}`, `${t.remote}.${t.remotePort}`, IOS_STATE[t.state]]);
  if (all) for (const port of listeners(d)) rows.push([(0x68000000 + port * 16).toString(16).toUpperCase(), `0.0.0.0.${port}`, '*.*', 'LISTEN']);
  const line = (r: string[]) => `${r[0]!.padEnd(10)}${r[1]!.padEnd(28)}${r[2]!.padEnd(28)}${r[3]}`;
  return [line(['TCB', 'Local Address', 'Foreign Address', '(state)']), ...rows.map(line)].join('\n');
}

/** Windows `netstat -an`: listening ports, then connections. */
export function windowsNetstat(d: IpDevice): string {
  const row = (local: string, foreign: string, state: string) => `  TCP    ${local.padEnd(23)}${foreign.padEnd(23)}${state}`;
  return [
    '',
    'Active Connections',
    '',
    '  Proto  Local Address          Foreign Address        State',
    ...listeners(d).map((p) => row(`0.0.0.0:${p}`, '0.0.0.0:0', 'LISTENING')),
    ...d.tcp.list().map((t: Tcb) => row(`${t.local}:${t.localPort}`, `${t.remote}:${t.remotePort}`, WINDOWS_STATE[t.state])),
  ].join('\n');
}

/** Linux `ss -tan` (and `netstat -tan`, close enough). */
export function linuxSs(d: IpDevice): string {
  const row = (state: string, local: string, peer: string) => `${state.padEnd(11)}${'0'.padEnd(7)}${'0'.padEnd(8)}${local.padStart(20)}${peer.padStart(22)}`;
  return [
    `${'State'.padEnd(11)}${'Recv-Q'.padEnd(7)}${'Send-Q'.padEnd(8)}${'Local Address:Port'.padStart(20)}${'Peer Address:Port'.padStart(22)}`,
    ...listeners(d).map((p) => row('LISTEN', `0.0.0.0:${p}`, '0.0.0.0:*')),
    ...d.tcp.list().map((t) => row(LINUX_STATE[t.state], `${t.local}:${t.localPort}`, `${t.remote}:${t.remotePort}`)),
  ].join('\n');
}

export const TCP_COMMANDS: Command[] = [
  { syntax: 'show tcp brief', modes: EXEC, help: 'TCP connections: local and foreign address and state', run: (s) => showTcpBrief(requireIp(s), false) },
  { syntax: 'show tcp brief all', modes: EXEC, help: 'TCP connections, plus the ports listening', run: (s) => showTcpBrief(requireIp(s), true) },
  { syntax: 'ip tcp synwait-time <seconds>', modes: ['config'], help: 'How long an outgoing connection waits for a SYN-ACK (5-300, default 30)', run: (s, [n]) => void (requireIos(s).synWaitSeconds = int(n, 5, 300)) },
  { syntax: 'no ip tcp synwait-time', modes: ['config'], help: 'Back to 30 seconds', run: (s) => void (requireIos(s).synWaitSeconds = 30) },
  { syntax: 'ip unreachables', modes: IF_MODES, help: 'Send ICMP unreachables for packets dropped here (default)', run: (s) => void (iface(s).unreachables = undefined) },
  { syntax: 'no ip unreachables', modes: IF_MODES, help: 'Drop silently: senders time out instead of hearing "unreachable"', run: (s) => void (iface(s).unreachables = false) },
];
