import type { Frame } from '../core/frames';
import { cableWorks, type Link, type Topology } from '../core/topology';
import type { ScheduledEvent } from '../core/scheduler';
import { nextMac, type Ipv4Address, type MacAddress } from '../core/addressing';
import type { Ipv6Address } from '../core/ipv6';

export type SwitchportMode = 'access' | 'trunk';

/**
 * - `physical`: a port with a cable socket.
 * - `subinterface`: a router sub-interface (Gi0/0.10) that rides its parent's cable with an 802.1Q tag.
 * - `svi`: a switch virtual interface (Vlan10), the switch's own Layer 3 presence in a VLAN.
 * - `loopback`: a virtual interface that is always up once enabled.
 * - `port-channel`: an EtherChannel (Port-channel1), up while at least one member port is bundled.
 * - `radio`: an 802.11 radio. It takes no cable; a client's radio is up while it is associated.
 */
export type InterfaceKind = 'physical' | 'subinterface' | 'svi' | 'loopback' | 'port-channel' | 'radio';

/** Every kind of device the simulator can build. */
export type DeviceKind = 'pc' | 'server' | 'switch' | 'router' | 'wlc' | 'ap';

/** Why a port was err-disabled. `shutdown` then `no shutdown` brings it back. */
export type ErrDisableReason = 'bpduguard' | 'psecure-violation' | 'arp-inspection' | 'storm-control';

export type ChannelMode = 'on' | 'active' | 'passive' | 'desirable' | 'auto';

export type ViolationMode = 'shutdown' | 'restrict' | 'protect';

export interface SecureMac {
  mac: MacAddress;
  vlan: number;
  type: 'static' | 'sticky' | 'dynamic';
}

/** `switchport port-security ...` on an access port. */
export interface PortSecurityConfig {
  enabled: boolean;
  maximum: number;
  violation: ViolationMode;
  sticky: boolean;
  addresses: SecureMac[];
  violations: number;
  /** The source MAC and VLAN of the last frame seen, as `show port-security interface` reports it. */
  lastSource?: { mac: MacAddress; vlan: number };
}

/** Per-port spanning tree settings. */
export interface InterfaceStpConfig {
  portfast?: boolean;
  bpduGuard?: boolean;
  /** `spanning-tree guard root`: never let this port become the root port. */
  guardRoot?: boolean;
  cost?: number;
  priority?: number;
}

export interface Ipv6InterfaceAddress {
  address: Ipv6Address;
  prefix: number;
  /** Typed as `<prefix>/64 eui-64`; the interface ID comes from the MAC. */
  eui64?: boolean;
  /** Learned from a router advertisement (SLAAC). */
  slaac?: boolean;
}

export interface Ipv6InterfaceConfig {
  /** `ipv6 enable`: a link-local address without any global one. */
  enabled: boolean;
  addresses: Ipv6InterfaceAddress[];
  /** `ipv6 address fe80::1 link-local`; otherwise the link-local address is derived with EUI-64. */
  linkLocal?: Ipv6Address;
  /** `ipv6 address autoconfig` on a router, or SLAAC on a PC. */
  autoconfig?: boolean;
}

export interface Interface {
  name: string; // "GigabitEthernet0/1"
  readonly fullName: string; // "SW1 Gi0/1"
  kind: InterfaceKind;
  device: Device;
  mac: MacAddress;
  adminUp: boolean;
  link?: Link;
  /** Line protocol state. Physical ports need a cable; virtual interfaces follow their own rules. */
  readonly isUp: boolean;
  /** Frames sent and received, for SNMP's ifInUcastPkts and ifOutUcastPkts. */
  counters: { in: number; out: number };
  // Layer 3 (routers, PCs, SVIs)
  ip?: { address: Ipv4Address; prefix: number };
  // Sub-interfaces
  parent?: Interface;
  /** `encapsulation dot1Q <vlan>` on a sub-interface. */
  encapVlan?: number;
  encapNative?: boolean;
  // SVIs
  vlan?: number;
  // Layer 2 (switches)
  mode: SwitchportMode;
  accessVlan: number;
  allowedVlans: Set<number> | 'all';
  nativeVlan: number;
  description?: string;
  /** `bandwidth` in kbps, used for the OSPF cost. Defaults to the port speed. */
  bandwidth?: number;
  /** Per-interface OSPF settings (`ip ospf ...`). */
  ospf?: InterfaceOspfConfig;
  /** `no ip unreachables` sets this to false: packets this interface receives are dropped without an ICMP error. */
  unreachables?: boolean;
  /** `ip access-group <acl> in|out`. */
  accessGroup?: { in?: string; out?: string };
  /** `ip nat inside` / `ip nat outside`. */
  nat?: 'inside' | 'outside';
  /** `ip helper-address`: DHCP relay targets. */
  helpers?: Ipv4Address[];
  /** `ip address dhcp`: the address comes from a DHCP server. */
  dhcpClient?: boolean;
  /** Set when a violation shut the port down (BPDU guard, port security). */
  errDisabled?: ErrDisableReason;
  /** `channel-group <n> mode <mode>` on a member port. */
  channelGroup?: { id: number; mode: ChannelMode };
  /** Members only: true while the port is bundled into its port-channel. */
  bundled?: boolean;
  stp?: InterfaceStpConfig;
  portSecurity?: PortSecurityConfig;
  ipv6?: Ipv6InterfaceConfig;
  /** `no cdp enable` sets this to false. */
  cdp?: boolean;
  /** `no mdix auto` sets this to false. Auto-MDIX is on by default, so any cable type works. */
  mdix?: boolean;
  /** `no lldp transmit` / `no lldp receive`. */
  lldp?: { transmit?: boolean; receive?: boolean };
  /** HSRP groups on this interface (`standby ...`). */
  hsrp?: HsrpInterfaceConfig;
  /** `ip dhcp snooping trust` and `ip dhcp snooping limit rate`. */
  dhcpSnooping?: { trust?: boolean; rateLimit?: number };
  /** `ip dhcp relay information trusted`: accept DHCP packets carrying option 82 without a relay address. */
  dhcpRelayTrusted?: boolean;
  /** `ip arp inspection trust` and `ip arp inspection limit rate <pps> [burst interval <s>]` (`none` for no limit). */
  arpInspection?: { trust?: boolean; rate?: number | 'none'; burst?: number };
  /** `ip verify source`: IP Source Guard filters on the source IP, or on IP and MAC with `port-security`. */
  sourceGuard?: 'ip' | 'ip-mac';
  /** VRRP groups on this interface (`vrrp ...`). */
  vrrp?: VrrpGroupConfig[];
  /** GLBP groups on this interface (`glbp ...`). */
  glbp?: GlbpGroupConfig[];
  /** `storm-control ...` thresholds and action. */
  stormControl?: StormControlConfig;
  /** `ipv6 nd raguard attach-policy [name]`: the RA guard policy on this port. */
  raGuard?: string;
  /** `service-policy input|output <policy-map>`. */
  servicePolicy?: { input?: string; output?: string };
  /** `mls qos trust dscp|cos`: keep the marking that arrives (with `mls qos` on, untrusted ports reset DSCP to 0). */
  qosTrust?: 'dscp' | 'cos';
  /** `speed 10|100|1000` in Mbps: the rate the port really sends at. Unset means auto (the port's full speed). */
  speed?: number;
  /** Output queue results from traffic generator runs (`show interfaces`). */
  queueStats?: QueueStats;
}

/** What traffic generator runs did to an interface's output queue. */
export interface QueueStats {
  packets: number;
  bytes: number;
  drops: number;
  /** Over the last run, in bps. */
  outputRate: number;
  depth: number;
  /** Queue capacity: the 40-packet hold queue, or the sum of the service policy's class queues. */
  max: number;
}

/** Full rate of a port in Mbps, from its name: Ethernet 10, FastEthernet 100, GigabitEthernet 1000, Serial a T1. */
export function portSpeedMbps(i: Interface): number {
  const base = i.parent ?? i;
  if (base.speed) return base.speed;
  const n = base.name.toLowerCase();
  if (n.startsWith('fastethernet')) return 100;
  if (n.startsWith('serial')) return 1.544;
  if (n.startsWith('ethernet')) return 10;
  if (n.startsWith('tengigabit')) return 10_000;
  return 1000;
}

export interface VrrpGroupConfig {
  group: number;
  vip?: Ipv4Address;
  priority: number;
  /** On by default in VRRP, unlike HSRP. */
  preempt: boolean;
  description?: string;
}

export type GlbpLoadBalancing = 'round-robin' | 'weighted' | 'host-dependent';

export interface GlbpGroupConfig {
  group: number;
  vip?: Ipv4Address;
  priority: number;
  /** AVG preemption: off by default, as in HSRP. */
  preempt: boolean;
  weighting: number;
  loadBalancing: GlbpLoadBalancing;
}

/** One storm-control threshold: a percentage of the link, or packets per second. */
export interface StormLevel {
  unit: 'percent' | 'pps';
  rising: number;
  /** Traffic must drop below this before the port forwards again (defaults to `rising`). */
  falling?: number;
}

export interface StormControlConfig {
  broadcast?: StormLevel;
  multicast?: StormLevel;
  unicast?: StormLevel;
  /** `storm-control action shutdown` err-disables the port; `trap` also sends an SNMP trap. Otherwise excess frames are dropped. */
  action?: 'shutdown' | 'trap';
}

export interface HsrpGroupConfig {
  group: number;
  vip?: Ipv4Address;
  priority: number;
  preempt: boolean;
  /** `standby <g> track <interface> [decrement]`: lower the priority while that interface is down. */
  tracks: { iface: string; decrement: number }[];
}

export interface HsrpInterfaceConfig {
  version: 1 | 2;
  groups: HsrpGroupConfig[];
}

export interface InterfaceOspfConfig {
  /** `ip ospf <pid> area <area>`: enables OSPF here without a `network` statement. */
  process?: { pid: number; area: number };
  cost?: number;
  priority?: number;
  helloInterval?: number;
  deadInterval?: number;
  network?: 'broadcast' | 'point-to-point';
}

/**
 * Ethernet only comes up when both ends of the cable are enabled and the pairs line up; a shut (or
 * err-disabled) far end, or the wrong cable with Auto-MDIX off at both ends, leaves us down/down.
 */
export function peerUp(i: Interface): boolean {
  const link = i.link;
  if (!link) return false;
  const far = link.a === i ? link.b : link.a;
  return far.adminUp && !far.errDisabled && cableWorks(link);
}

export function shortName(name: string): string {
  return name
    .replace(/^GigabitEthernet/, 'Gi')
    .replace(/^FastEthernet/, 'Fa')
    .replace(/^Ethernet/, 'Eth')
    .replace(/^Loopback/, 'Lo')
    .replace(/^Port-channel/, 'Po')
    .replace(/^Wireless/, 'Wi');
}

let deviceCounter = 0;

/** Set while `rebuildInPlace` runs: the next device constructed re-initialises this one instead. */
let reviving: Device | undefined;

/**
 * Re-runs a device's constructors on the existing object, as a power cycle would: every field goes
 * back to its factory value, but the object (its id, and everything that refers to it) stays the
 * same. The base constructor hands back the old object, so every subclass field initialiser and
 * constructor body runs against it and the closures they create point at it.
 */
export function rebuildInPlace(device: Device, build: () => Device): void {
  reviving = device;
  try {
    build();
  } finally {
    reviving = undefined;
  }
}

export abstract class Device {
  abstract readonly kind: DeviceKind;
  /** Stable identity: survives `hostname` changes, so the UI and topology can key on it. */
  readonly id = `dev${++deviceCounter}`;
  readonly interfaces: Interface[] = [];
  protected topology?: Topology;
  /** Syslog-style messages, shown in the device console and the log panel. */
  readonly log: string[] = [];

  constructor(public hostname: string) {
    if (reviving) {
      const again = reviving;
      reviving = undefined;
      // eslint-disable-next-line no-constructor-return
      return again as this;
    }
  }

  attach(topology: Topology): void {
    this.topology = topology;
  }

  /** The topology this device belongs to, if any. */
  get network(): Topology | undefined {
    return this.topology;
  }

  protected addInterface(name: string, adminUp: boolean, kind: InterfaceKind = 'physical', isUp?: (i: Interface) => boolean): Interface {
    const upRule = isUp ?? ((i: Interface) => i.adminUp && !i.errDisabled && peerUp(i));
    const iface: Interface = {
      name,
      kind,
      get fullName() {
        return `${this.device.hostname} ${shortName(this.name)}`;
      },
      device: this,
      mac: nextMac(),
      adminUp,
      get isUp() {
        return upRule(this);
      },
      counters: { in: 0, out: 0 },
      mode: 'access',
      accessVlan: 1,
      allowedVlans: 'all',
      nativeVlan: 1,
    };
    this.interfaces.push(iface);
    return iface;
  }

  /** Accepts "Gi0/1", "g0/1", "GigabitEthernet0/1". */
  iface(name: string): Interface {
    const found = this.findIface(name);
    if (!found) throw new Error(`${this.hostname} has no interface ${name}`);
    return found;
  }

  findIface(name: string): Interface | undefined {
    const wanted = normaliseIfName(name);
    return this.interfaces.find((i) => normaliseIfName(i.name) === wanted);
  }

  /**
   * The `interface <name>` command. Devices that support virtual interfaces (sub-interfaces,
   * SVIs, loopbacks) override this to create them on first use, like IOS does.
   */
  configureInterface(name: string): Interface {
    return this.iface(name);
  }

  /** Physical ports without a cable, in order. Used when the UI draws a new link. */
  freePorts(): Interface[] {
    return this.interfaces.filter((i) => i.kind === 'physical' && !i.link);
  }

  protected send(out: Interface, frame: Frame): void {
    this.topology?.transmit(out, frame);
  }

  protected get now(): number {
    return this.topology?.scheduler.now ?? 0;
  }

  protected schedule(delayMs: number, label: string, run: () => void): ScheduledEvent | undefined {
    return this.topology?.scheduler.schedule(delayMs, `${this.hostname}: ${label}`, run);
  }

  protected cancel(event: ScheduledEvent | undefined): void {
    if (event) this.topology?.scheduler.cancel(event);
  }

  /** A frame arrived on `on`. Over the air, `from` is the sending radio. */
  abstract receive(on: Interface, frame: Frame, from?: Interface): void;

  /** Start of a convergence round: send periodic control-plane messages (OSPF hellos). */
  tick(): void {}

  /** End of a convergence round. Returns true when state changed and another round is needed. */
  settle(): boolean {
    return false;
  }

  /** The virtual clock moved: run anything that was waiting for a time (a scheduled reload). True when something happened. */
  runTimers(): boolean {
    return false;
  }
}

const IF_PREFIXES: Record<string, string> = {
  gi: 'gigabitethernet',
  fa: 'fastethernet',
  eth: 'ethernet',
  e: 'ethernet',
  g: 'gigabitethernet',
  f: 'fastethernet',
  lo: 'loopback',
  vl: 'vlan',
  po: 'port-channel',
};

/** Canonical lower-case interface name: "g0/1" and "GigabitEthernet 0/1" both become "gigabitethernet0/1". */
export function normaliseIfName(name: string): string {
  const m = /^([a-z-]+)\s*([\d/.]+)$/i.exec(name.trim());
  if (!m) return name.toLowerCase();
  const [, type = '', num = ''] = m;
  const lower = type.toLowerCase();
  const full = Object.values(IF_PREFIXES).find((p) => p === lower) ?? IF_PREFIXES[lower] ?? Object.values(IF_PREFIXES).find((p) => p.startsWith(lower)) ?? lower;
  return `${full}${num}`;
}

/** Proper-case IOS name for a normalised one: "gigabitethernet0/0.10" -> "GigabitEthernet0/0.10". */
export function displayIfName(name: string): string {
  const n = normaliseIfName(name);
  const proper: Record<string, string> = {
    gigabitethernet: 'GigabitEthernet',
    fastethernet: 'FastEthernet',
    ethernet: 'Ethernet',
    loopback: 'Loopback',
    vlan: 'Vlan',
    'port-channel': 'Port-channel',
  };
  const m = /^([a-z-]+)(.*)$/.exec(n);
  if (!m) return name;
  return `${proper[m[1]!] ?? m[1]}${m[2]}`;
}
