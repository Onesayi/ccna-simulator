import type { LabDefinition } from '../types';
import { discoveryLabs } from './discovery';
import { fhrpLabs } from './fhrp';
import { fileLabs } from './files';
import { l2ProtectionLabs } from './l2-protection';
import { qosLabs } from './qos';
import { qosCongestionLabs } from './qos-congestion';
import { infrastructureLabs } from './infrastructure';
import { ipv6Labs } from './ipv6';
import { securityLabs } from './security';
import { arpSecurityLabs } from './arp-security';
import { stpLabs } from './stp';
import { operationsLabs } from './operations';
import { ospfLabs } from './ospf';
import { routingLabs } from './routing';
import { serviceLabs } from './services';
import { switchingLabs } from './switching';
import { wirelessLabs } from './wireless';
import { managementLabs } from './management';
import { netconfLabs } from './netconf';
import { dnsLabs } from './dns';
import { reloadLabs } from './reload';
import { archiveLabs } from './archive';
import { tcpLabs } from './tcp';

/** Suggested study order: fundamentals, switching, routing, services, then the mixed troubleshooting and capstone labs. */
const ORDER = [
  'router-basics',
  'cable-types',
  'subnetting-hosts',
  'ipv6-addressing',
  'tcp-handshake',
  'vlans-basic',
  'trunk-two-switches',
  'router-on-a-stick',
  'l3-switch-svi',
  'switch-management',
  'stp-root-bridge',
  'stp-portfast-bpduguard',
  'etherchannel-lacp',
  'etherchannel-troubleshoot',
  'cdp-lldp-map',
  'cdp-native-vlan',
  'static-routing',
  'default-route',
  'floating-static',
  'ipv6-static-routing',
  'ipv6-troubleshoot',
  'ospf-single-area',
  'ospf-dr-bdr',
  'ospf-troubleshoot',
  'hsrp-basic',
  'hsrp-troubleshoot',
  'vrrp-basic',
  'glbp-load-balancing',
  'dhcp-server',
  'dhcp-relay',
  'dns-records',
  'dns-troubleshoot',
  'nat-pat',
  'nat-static',
  'acl-standard',
  'acl-extended',
  'acl-troubleshoot',
  'acl-established',
  'port-security',
  'port-security-errdisable',
  'dhcp-snooping',
  'dhcp-snooping-troubleshoot',
  'dynamic-arp-inspection',
  'dai-arp-acl',
  'ip-source-guard',
  'storm-control',
  'ra-guard',
  'qos-marking',
  'qos-trust-boundary',
  'qos-congestion',
  'qos-shaping',
  'qos-congestion-troubleshoot',
  'qos-tcp-vs-udp',
  'qos-wred',
  'wlan-wpa2-psk',
  'ap-join-option43',
  'wireless-channels',
  'wlan-enterprise-guest',
  'wireless-troubleshoot',
  'ssh-remote-access',
  'reload-startup-config',
  'config-backup',
  'ftp-restore',
  'factory-reset-switch',
  'password-recovery',
  'reload-safety-net',
  'config-archive',
  'config-replace-rollback',
  'config-revert-timer',
  'aaa-tacacs',
  'aaa-radius-troubleshoot',
  'syslog-read',
  'ntp-clock',
  'snmp-v2c-traps',
  'snmpv3-secure',
  'restconf-api',
  'netconf-yang',
  'netconf-troubleshoot',
  'ansible-playbook',
  'capture-the-fault',
  'tcp-timeout-troubleshoot',
  'fix-the-office',
  'capstone-two-sites',
  'capstone-branch-internet',
];

const ALL = [...infrastructureLabs, ...ipv6Labs, ...switchingLabs, ...stpLabs, ...discoveryLabs, ...routingLabs, ...ospfLabs, ...fhrpLabs, ...serviceLabs, ...securityLabs, ...arpSecurityLabs, ...operationsLabs, ...wirelessLabs, ...managementLabs, ...netconfLabs, ...dnsLabs, ...l2ProtectionLabs, ...qosLabs, ...qosCongestionLabs, ...fileLabs, ...reloadLabs, ...archiveLabs, ...tcpLabs];

export const LABS: LabDefinition[] = [
  ...ORDER.map((id) => ALL.find((l) => l.id === id)).filter((l): l is LabDefinition => l !== undefined),
  // Anything not yet placed in ORDER still shows up, at the end.
  ...ALL.filter((l) => !ORDER.includes(l.id)),
];

export function findLab(id: string): LabDefinition | undefined {
  return LABS.find((l) => l.id === id);
}
