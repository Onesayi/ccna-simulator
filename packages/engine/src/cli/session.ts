import { isValidIp, parsePrefix, networkAddress } from '../core/addressing';
import { isValidIpv6, normaliseIpv6 } from '../core/ipv6';
import type { Interface } from '../devices/device';
import type { Device } from '../devices/device';
import type { IpDevice } from '../devices/ip-device';
import { Router } from '../devices/router';
import { Switch, type RaGuardPolicy } from '../devices/switch';
import type { ClassMap, PolicyClass, PolicyMap } from '../services/qos';
import { L2_TRAFFIC_COMMANDS } from './commands-l2traffic';
import { QOS_COMMANDS } from './commands-qos';
import type { OspfProcess } from '../routing/ospf';
import type { Acl } from '../services/acl';
import type { ArpAcl } from '../switching/arp-inspection';
import type { DhcpPool } from '../services/dhcp';
import { IosDevice } from '../devices/ios-device';
import type { LineConfig } from '../services/management';
import type { AaaGroup, AaaServer } from '../services/aaa';
import { AAA_COMMANDS } from './commands-aaa';
import { SNMP_COMMANDS } from './commands-snmp';
import { MANAGEMENT_COMMANDS } from './commands-management';
import { HSRP_COMMANDS } from './commands-hsrp';
import { FHRP_COMMANDS } from './commands-fhrp';
import { FILE_COMMANDS, applyConfigLines } from './commands-files';
import { RELOAD_COMMANDS } from './commands-reload';
import { TCP_COMMANDS } from './commands-tcp';
import { ARCHIVE_COMMANDS } from './commands-archive';
import { DNS_COMMANDS, resolveHost, unknownWord } from './commands-dns';
import { telnet } from './commands-services';
import { Interaction, type Shell } from './remote';
import { completeLine, continuations, matchingKeywords, previousKeyword, type GrammarEntry } from './completion';

export type { Shell } from './remote';
import { CONFIG_MODES, EXEC, IF_MODES, L2_IF_MODES, iface, ip, parseVlanList, requireIp, requireSwitch, vlanId, type Command, type Mode, type Session } from './common';
import { IPV6_COMMANDS } from './commands-ipv6';
import { OSPF_COMMANDS } from './commands-ospf';
import { SERVICE_COMMANDS } from './commands-services';
import { SWITCHING_COMMANDS } from './commands-switching';
import { L2_SECURITY_COMMANDS } from './commands-l2security';
import {
  formatIosPing,
  formatIosTraceroute,
  interfaceStatus,
  runningConfig,
  showArp,
  showInterfacesSwitchport,
  showIpIntBrief,
  showIpInterface,
  showIpRoute,
  showLogging,
  showMacTable,
  showTrunks,
  showVlanBrief,
} from './show';

const PROMPT_SUFFIX: Record<Mode, string> = {
  user: '>',
  privileged: '#',
  config: '(config)#',
  'config-if': '(config-if)#',
  'config-if-range': '(config-if-range)#',
  'config-subif': '(config-subif)#',
  'config-vlan': '(config-vlan)#',
  'config-router': '(config-router)#',
  'dhcp-config': '(dhcp-config)#',
  'config-std-nacl': '(config-std-nacl)#',
  'config-ext-nacl': '(config-ext-nacl)#',
  'config-arp-nacl': '(config-arp-nacl)#',
  'config-line': '(config-line)#',
  'config-radius-server': '(config-radius-server)#',
  'config-server-tacacs': '(config-server-tacacs)#',
  'config-sg-radius': '(config-sg-radius)#',
  'config-sg-tacacs+': '(config-sg-tacacs+)#',
  'config-ra-guard': '(config-ra-guard)#',
  'config-cmap': '(config-cmap)#',
  'config-pmap': '(config-pmap)#',
  'config-pmap-c': '(config-pmap-c)#',
  'config-archive': '(config-archive)#',
  'config-archive-log-cfg': '(config-archive-log-cfg)#',
};

/** Sub-modes inside sub-modes: a command the inner one does not know is tried in its parent first. */
const PARENT_MODE: Partial<Record<Mode, Mode>> = { 'config-archive-log-cfg': 'config-archive' };

let sessionCounter = 0;

export interface CliOptions {
  /** A telnet or SSH session rather than the console: `exit` closes it and `enable` needs a password. */
  remote?: boolean;
  /** Privilege 15 users log straight into privileged EXEC. */
  privilege?: number;
  /** Skips the console login, for scripts that configure a device rather than a person at the console. */
  loggedIn?: boolean;
  /** The user logged in over a VTY line, for the configuration change logger. */
  user?: string;
  /** Typed by the simulator itself (boot, configure replace): not recorded by the change logger. */
  internal?: boolean;
}

/** A command line with its abbreviated keywords written out ("int g0/1" → "interface g0/1"). */
function expandCommand(syntax: string, words: string[], negated: boolean): string {
  const tokens = syntax.replace(/^no /, '').split(' ');
  const typed = negated ? words.slice(1) : words;
  const out = typed.map((w, i) => {
    const tok = tokens[i];
    return tok && !tok.startsWith('<') && i < tokens.length ? tok : w;
  });
  return `${negated ? 'no ' : ''}${out.join(' ')}`;
}

/**
 * One terminal attached to one router or switch. Parses IOS-style input with abbreviation
 * support and returns the text a real device would print.
 */
export class CliSession implements Shell, Session {
  mode: Mode = 'user';
  currentInterface?: Interface;
  currentRange?: Interface[];
  currentVlan?: number;
  currentOspf?: OspfProcess;
  currentPool?: DhcpPool;
  currentAcl?: Acl;
  currentArpAcl?: ArpAcl;
  currentLine?: LineConfig;
  currentAaaServer?: AaaServer;
  currentAaaGroup?: AaaGroup;
  currentRaGuard?: RaGuardPolicy;
  currentClassMap?: ClassMap;
  currentPolicyMap?: PolicyMap;
  currentPolicyClass?: PolicyClass;
  readonly io = new Interaction();
  readonly remote: boolean;
  readonly user: string;
  /** This session's number in `show archive log config`. */
  readonly sessionId = ++sessionCounter;
  private readonly internal: boolean;
  closed = false;
  /** Set by `reload`: the device restarts once the command's output is done. */
  reloadRequested?: string;
  /** The device's boot count this session last saw; a different one means the device reloaded under us. */
  private seenBoot: number;
  /** ROMMON's prompt counter (`rommon 1 >`). */
  private rommonLine = 1;

  constructor(
    readonly device: Device,
    options: CliOptions = {},
  ) {
    this.remote = options.remote ?? false;
    this.user = this.remote ? `${options.user ?? 'unknown'}@vty0` : 'console@console';
    this.internal = options.internal ?? false;
    this.seenBoot = device instanceof IosDevice ? device.bootCount : 0;
    if (device instanceof IosDevice && device.inRommon && !this.remote) return;
    if ((options.privilege ?? 1) >= 15) this.mode = 'privileged';
    if (!this.remote && !options.loggedIn && device instanceof IosDevice && device.consoleLoginRequired) this.consoleLogin(device);
  }

  /** True when the device reloaded since this session last looked. */
  private get rebooted(): boolean {
    return this.device instanceof IosDevice && this.device.bootCount !== this.seenBoot;
  }

  /**
   * The device came back from a reload: a telnet or SSH session is gone; the console prints the
   * boot messages and starts again at user EXEC (or the login prompt, or ROMMON).
   */
  private afterBoot(): string {
    const d = this.device as IosDevice;
    this.seenBoot = d.bootCount;
    this.resetContext();
    this.io.pending = undefined;
    this.io.remote = undefined;
    if (this.remote) {
      this.closed = true;
      return '';
    }
    this.rommonLine = 1;
    if (d.inRommon) return d.bootText;
    const out = [...(d.shutdownNotice ? [d.shutdownNotice.trimStart()] : []), d.bootText, ...d.log];
    d.shutdownNotice = undefined;
    const ready = (): string => {
      const done = '\nPress RETURN to get started!\n';
      if (!d.consoleLoginRequired) return done;
      this.consoleLogin(d);
      return `${done}\n\nUser Access Verification\n`;
    };
    if (d.bootedBlank) {
      out.push('', '         --- System Configuration Dialog ---', '');
      const dialog = (answer: string): string => {
        const a = answer.toLowerCase();
        if (a === 'no' || a === 'n') return ready();
        if (a === 'yes' || a === 'y') return `% Setup mode is not part of the simulator: configure ${d.hostname} from the CLI.\n${ready()}`;
        this.io.ask('Would you like to enter the initial configuration dialog? [yes/no]: ', dialog);
        return "% Please answer 'yes' or 'no'.";
      };
      this.io.ask('Would you like to enter the initial configuration dialog? [yes/no]: ', dialog);
    } else out.push(ready());
    return out.join('\n');
  }

  private resetContext(): void {
    this.mode = 'user';
    this.currentInterface = this.currentRange = this.currentVlan = this.currentOspf = this.currentPool = undefined;
    this.currentAcl = this.currentArpAcl = this.currentLine = this.currentAaaServer = this.currentAaaGroup = undefined;
    this.currentRaGuard = this.currentClassMap = this.currentPolicyMap = this.currentPolicyClass = undefined;
  }

  /** Output that arrived without a command: the device reloaded on a timer, or a telnet session it hosted ended. */
  drain(): string {
    if (this.rebooted) return this.afterBoot();
    return this.io.drain();
  }

  /**
   * Ctrl+Break on the console. Within a minute of a router booting it stops the boot in ROMMON,
   * the first step of password recovery. At any other time IOS ignores it.
   */
  sendBreak(): string {
    const d = this.device;
    if (this.remote || !(d instanceof Router) || d.inRommon) return '';
    if ((d.network?.scheduler.now ?? 0) - d.bootedAt > BREAK_WINDOW_MS) return '';
    d.reload('power-on', { rommon: true });
    return this.afterBoot();
  }

  /** ROMMON, the router's boot monitor: enough of it for password recovery. */
  private rommon(line: string): string {
    const d = this.device as Router;
    const words = line.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '';
    this.rommonLine++;
    const [cmd = '', arg] = words;
    switch (cmd.toLowerCase()) {
      case 'confreg': {
        if (!arg) return `Configuration Summary\n(Virtual Configuration Register: ${IosDevice.register(d.nextConfigRegister)})`;
        const value = /^0x[0-9a-f]{1,4}$/i.test(arg) ? parseInt(arg, 16) : NaN;
        if (Number.isNaN(value)) return `monitor: bad configuration register value "${arg}"`;
        d.nextConfigRegister = value;
        return '\nYou must reset or power cycle for new config to take effect';
      }
      case 'reset':
      case 'boot':
      case 'i':
        d.inRommon = false;
        d.reload('power-on');
        d.network?.converge();
        return this.afterBoot();
      case 'dir':
        return [`         File size           Checksum   File name`, `   33591768 bytes (0x2008f58)   0x5c4a   ${d.imageName}`, ...[...d.flash].map(([n, data]) => `${String(data.length).padStart(11)} bytes                0x0000   ${n}`)].join('\n');
      case 'help':
      case '?':
        return ['boot               boot up an external process', 'confreg            configuration register utility', 'dir                list files in file system', 'help               monitor builtin command help', 'reset              system reset'].join('\n');
      default:
        return `monitor: command "${cmd}" not found`;
    }
  }

  /** Asks for console credentials; the session gets a prompt only once they check out. */
  private consoleLogin(d: IosDevice): void {
    this.mode = 'user';
    const steps = d.loginPrompts('console', 'console');
    const finish = (user: string | undefined, pw: string): string => {
      const r = d.login('console', 'console', user, pw);
      if (!r.ok) {
        this.consoleLogin(d);
        return r.reason;
      }
      if (r.privilege >= 15) this.mode = 'privileged';
      return '';
    };
    const askPassword = (user: string | undefined) => this.io.ask('Password: ', (pw) => finish(user, pw), true);
    if (steps[0] === 'username') {
      this.io.ask('Username: ', (user) => {
        askPassword(user);
        return '';
      });
    } else askPassword(undefined);
  }

  /** `exit` or `logout` on the console: back to the login prompt if one is configured. */
  logOut(): string | void {
    const d = this.device;
    this.mode = 'user';
    if (!(d instanceof IosDevice) || !d.consoleLoginRequired) return;
    if (d.aaa.newModel) d.aaa.account('stop', undefined);
    this.consoleLogin(d);
    return `\n${d.hostname} con0 is now available\n\n\nUser Access Verification\n`;
  }

  get prompt(): string {
    if (this.io.prompt === undefined && this.device instanceof IosDevice && this.device.inRommon && !this.remote) return `rommon ${this.rommonLine} > `;
    return this.io.prompt ?? `${this.device.hostname}${PROMPT_SUFFIX[this.mode]}`;
  }

  get masked(): boolean {
    return this.io.masked;
  }

  get instantHelp(): boolean {
    return this.io.instantHelp;
  }

  spawn(device: IosDevice, privilege: number, user?: string): Shell {
    return new CliSession(device, { remote: true, privilege, user });
  }

  execute(line: string): string {
    // The device reloaded while this session was idle (a timer, or a reload from another session).
    if (this.rebooted) return this.afterBoot();
    if (this.device instanceof IosDevice && this.device.inRommon && !this.remote && !this.io.active) return this.rommon(line);
    const out = this.run(line);
    const reason = this.reloadRequested;
    if (reason === undefined || !(this.device instanceof IosDevice)) return out;
    this.reloadRequested = undefined;
    const by = this.remote ? 'vty0' : 'console';
    this.device.reload(reason);
    this.device.network?.converge();
    const notice = `%SYS-5-RELOAD: Reload requested by ${by}. Reload Reason: ${reason}.`;
    return [out, notice, this.afterBoot()].filter(Boolean).join('\n');
  }

  private run(line: string): string {
    if (this.io.active) {
      const logged = this.device.log.length;
      const remote = this.io.remote !== undefined;
      const out = this.io.execute(line);
      this.device.network?.converge();
      // Inside a telnet or SSH session, the far device prints its own messages.
      return remote ? out : [out, ...this.device.log.slice(logged)].filter(Boolean).join('\n');
    }
    const input = line.trim();
    if (!input) return '';
    if (input.endsWith('?')) return this.help(line.trimStart().slice(0, line.trimStart().lastIndexOf('?')));

    const words = input.split(/\s+/);
    // "do show ip route" from any config mode runs the EXEC command without leaving config.
    if (words[0]?.toLowerCase() === 'do' && CONFIG_MODES.includes(this.mode) && words.length > 1) {
      const saved = this.mode;
      this.mode = 'privileged';
      try {
        return this.execute(words.slice(1).join(' '));
      } finally {
        this.mode = saved;
      }
    }

    const negated = words[0]?.toLowerCase() === 'no';
    const typedIn = this.mode;
    let match = this.match(negated ? words.slice(1) : words, negated);
    for (let parent = PARENT_MODE[this.mode]; !match && parent; parent = PARENT_MODE[parent]) {
      const saved = this.mode;
      this.mode = parent;
      match = this.match(negated ? words.slice(1) : words, negated);
      if (!match) this.mode = saved;
    }
    if (!match && this.mode !== 'config' && CONFIG_MODES.includes(this.mode)) {
      // Like IOS, a global configuration command typed in a sub-mode drops back to global config.
      const saved = this.mode;
      this.mode = 'config';
      match = this.match(negated ? words.slice(1) : words, negated);
      if (!match) this.mode = saved;
    }
    if (match === 'ambiguous') return `% Ambiguous command:  "${input}"`;
    if (!match && EXEC.includes(this.mode) && words.length === 1 && !this.startsCommand(words[0]!)) {
      const out = unknownWord(this, words[0]!, telnet);
      this.device.network?.converge();
      return out;
    }
    if (!match) return `% Invalid input detected at '^' marker.`;
    const logged = this.device.log.length;
    const outputs: string[] = [];
    // In `interface range` mode an interface command runs once per port; anything else runs once.
    const targets = this.mode === 'config-if-range' && match.cmd.modes.includes('config-if-range') && this.currentRange ? this.currentRange : [this.currentInterface];
    // The change logger records the command the parser understood: keywords and interface names in full.
    const selectsInterface = match.cmd.syntax === 'interface <name...>';
    const record = CONFIG_MODES.includes(this.mode) && this.device instanceof IosDevice ? this.device : undefined;
    const log = (line: string) => {
      if (record && !this.internal) IosDevice.onConfigCommand?.(record, this, line, CONFIG_DEPTH[typedIn] ?? 1);
    };
    if (record) {
      record.configDirty = true;
      if (!selectsInterface) log(expandCommand(match.cmd.syntax, words, negated));
    }
    for (const target of targets) {
      this.currentInterface = target;
      try {
        outputs.push(match.cmd.run(this, match.args) ?? '');
      } catch (err) {
        outputs.push(`% ${(err as Error).message}`);
      }
      if (this.mode !== 'config-if-range') break;
    }
    if (record && selectsInterface) log(`interface ${this.currentInterface?.name ?? match.args[0]}`);
    const out = [...new Set(outputs)].filter(Boolean).join('\n');
    // Let routing protocols react, then show the console messages this device logged meanwhile.
    this.device.network?.converge();
    const messages = this.device.log.slice(logged);
    return [out, ...messages].filter(Boolean).join('\n');
  }

  /** True when some command in this mode starts with this word ("sh" for show). */
  private startsCommand(word: string): boolean {
    const w = word.toLowerCase();
    return COMMANDS.some((c) => c.modes.includes(this.mode) && !c.syntax.startsWith('<') && c.syntax.split(' ')[0]!.startsWith(w));
  }

  private match(words: string[], negated: boolean): { cmd: Command; args: string[] } | 'ambiguous' | undefined {
    const candidates = COMMANDS.filter((c) => c.modes.includes(this.mode) && c.syntax.startsWith('no ') === negated);
    let hits: { cmd: Command; args: string[] }[] = [];
    for (const cmd of candidates) {
      const tokens = cmd.syntax.replace(/^no /, '').split(' ');
      const greedy = tokens[tokens.length - 1]!.endsWith('...>');
      if (greedy ? words.length < tokens.length : tokens.length !== words.length) continue;
      const args: string[] = [];
      const ok = tokens.every((tok, i) => {
        const w = words[i] ?? '';
        if (tok.endsWith('...>')) return args.push(words.slice(i).join(' ')), true;
        // A sequence number is a number: "line con 0" in an ACL sub-mode is a global command, not entry "line".
        if (tok === '<seq>') return /^\d+$/.test(w) && (args.push(w), true);
        if (tok.startsWith('<')) return args.push(w), true;
        return tok.startsWith(w.toLowerCase());
      });
      if (ok) hits.push({ cmd, args });
    }
    // A command that starts with a free argument (ACL lines: "10 permit ...") only matches as a last resort.
    const keyworded = hits.filter((h) => !h.cmd.syntax.replace(/^no /, '').startsWith('<'));
    if (hits.length > 1 && keyworded.length) hits = keyworded;
    if (hits.length > 1) {
      // Prefer the command that matched more keywords ("mac-address sticky" over "mac-address <mac>"),
      // then the one whose keywords were typed in full ("ip" over "ipv6", "show vlan" over "show version").
      const tokens = (h: { cmd: Command }) => h.cmd.syntax.replace(/^no /, '').split(' ');
      const literals = (h: { cmd: Command }) => tokens(h).filter((t) => !t.startsWith('<')).length;
      const exact = (h: { cmd: Command }) => tokens(h).filter((t, i) => !t.startsWith('<') && t === words[i]?.toLowerCase()).length;
      for (const score of [literals, exact]) {
        const top = Math.max(...hits.map(score));
        hits = hits.filter((h) => score(h) === top);
        if (hits.length === 1) return hits[0];
      }
      return 'ambiguous';
    }
    return hits[0];
  }

  /**
   * IOS `?`. Straight after a word ("sh?") it lists the keywords that word can start; after a
   * space ("show ip ?") it lists the commands the line can still become, with `<cr>` when the
   * words typed already make a whole command. Abbreviations work as they do on Enter.
   */
  private help(typed: string): string {
    const grammar = this.grammar(this.mode);
    if (typed && !/\s$/.test(typed)) {
      const keywords = matchingKeywords(grammar, typed);
      return keywords.length ? keywords.join('  ') : '% Unrecognized command';
    }
    const words = typed.trim().split(/\s+/).filter(Boolean);
    const next = continuations(grammar, words);
    if (next.ambiguous) return `% Ambiguous command:  "${typed.trim()}"`;
    // A bare "?" lists the mode's own commands, not every EXEC command again behind "do".
    const entries = words.length ? next.entries : next.entries.filter((e) => !e.syntax.startsWith('do '));
    const lines = entries.map((e) => `  ${e.syntax.padEnd(40)} ${e.help}`);
    if (next.complete) lines.push('  <cr>');
    return lines.length ? lines.join('\n') : '% Unrecognized command';
  }

  /**
   * IOS Tab: completes the last word when it can only be one keyword, and adds a space. In a
   * configuration sub-mode, global configuration commands complete too (they run there as well).
   * After `interface`, a type abbreviation expands to its full name ("int g" -> "int GigabitEthernet").
   */
  complete(line: string): string | undefined {
    if (this.io.active) return this.io.remote ? this.io.complete(line) : undefined;
    const modes: Mode[] = this.mode !== 'config' && CONFIG_MODES.includes(this.mode) ? [this.mode, 'config'] : [this.mode];
    for (const mode of modes) {
      const grammar = this.grammar(mode);
      const done = completeLine(grammar, line) ?? this.completeInterface(grammar, line);
      if (done !== undefined) return done;
    }
    return line;
  }

  private completeInterface(grammar: GrammarEntry[], line: string): string | undefined {
    const m = /^(.*\s)([a-z-]+)$/i.exec(line);
    if (!m || !['interface', 'interfaces', 'range'].includes(previousKeyword(grammar, line) ?? '')) return undefined;
    const [, head = '', partial = ''] = m;
    const types = new Set(this.device.interfaces.map((i) => /^[A-Za-z-]+/.exec(i.name)![0]));
    if (this.device instanceof Router) types.add('Loopback');
    if (this.device instanceof Switch) for (const t of ['Vlan', 'Port-channel']) types.add(t);
    const hits = [...types].filter((t) => t.toLowerCase().startsWith(partial.toLowerCase()));
    return hits.length === 1 ? `${head}${hits[0]}` : undefined;
  }

  /** The commands this device accepts in `mode`; configuration modes also take `do <EXEC command>`. */
  private grammar(mode: Mode): GrammarEntry[] {
    const own = COMMANDS.filter((c) => c.modes.includes(mode) && this.supports(c)).flatMap(withChoices);
    if (!CONFIG_MODES.includes(mode)) return own;
    const exec = COMMANDS.filter((c) => c.modes.includes('privileged') && this.supports(c) && !c.syntax.startsWith('no ')).flatMap(withChoices);
    return [...own, ...exec.map((c) => ({ syntax: `do ${c.syntax}`, help: c.help }))];
  }

  private supports(c: Command): boolean {
    const isSwitch = this.device instanceof Switch;
    if (/arp inspection|arp access-list|verify source|source binding|errdisable|storm-control|raguard|device-role|mls qos/.test(c.syntax)) return isSwitch;
    if (/class-map|policy-map|service-policy/.test(c.syntax)) return !isSwitch;
    if (/switchport|vlan|mac address|trunk|default-gateway|ip routing|spanning-tree|channel|port-security|interfaces status/.test(c.syntax)) return isSwitch;
    if (/snooping/.test(c.syntax)) return isSwitch;
    if (/encapsulation|ospf|nat|dhcp|access|helper|bandwidth|router-id|passive|network|default-information|auto-cost|ipv6|standby|vrrp|glbp/.test(c.syntax)) return !isSwitch;
    return true;
  }
}

/** How deep a mode is, for the indentation of `show archive log config`. */
const CONFIG_DEPTH: Partial<Record<Mode, number>> = { config: 0, 'config-pmap-c': 2, 'config-archive-log-cfg': 2 };

/** How long after a boot starts a break still drops a router into ROMMON. */
const BREAK_WINDOW_MS = 60_000;

/** Replays configuration text from global configuration mode, as a boot does with the startup-config. */
IosDevice.openShell = (d) => new CliSession(d, { remote: true, privilege: 15, internal: true });

IosDevice.applyConfig = (d, text) => {
  const shell = new CliSession(d, { remote: true, privilege: 15, internal: true });
  // Warnings such as "% Login disabled on line" are not printed at boot; parse errors are.
  return applyConfigLines(shell, bootConfig(text)).filter((l, i, all) => !l.startsWith('%') || /^% (Invalid|Incomplete|Ambiguous)/.test(l) || /^% (Invalid|Incomplete|Ambiguous)/.test(all[i + 1] ?? ''));
};

/**
 * At boot, an interface the saved configuration does not shut is enabled: `shutdown` is the
 * factory default only for interfaces that never appear. (A copy into running-config does not do this.)
 */
export function bootConfig(text: string): string {
  const out: string[] = [];
  let inInterface = false;
  let shut = false;
  const close = () => {
    if (inInterface && !shut) out.push(' no shutdown');
    inInterface = false;
  };
  for (const line of text.split('\n')) {
    if (!line.startsWith(' ')) {
      close();
      if (/^interface /.test(line)) {
        inInterface = true;
        shut = false;
      }
    } else if (inInterface && line.trim() === 'shutdown') shut = true;
    out.push(line);
  }
  close();
  return out.join('\n');
}

/** A command, plus one grammar line per keyword its last argument takes ("switchport mode access"). */
function withChoices(c: Command): GrammarEntry[] {
  const head = c.syntax.slice(0, c.syntax.lastIndexOf(' '));
  return [c, ...(c.choices ?? []).map((k) => ({ syntax: `${head} ${k}`, help: c.help }))];
}

/** IOS prints link state changes as console syslog messages after `[no] shutdown`. */
function linkMessages(i: Interface, wasUp: boolean, wasAdmin: boolean): void {
  const out: string[] = [];
  if (!i.adminUp && wasAdmin) {
    out.push(`%LINK-5-CHANGED: Interface ${i.name}, changed state to administratively down`);
    if (wasUp) out.push(`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${i.name}, changed state to down`);
  } else if (i.adminUp && !wasAdmin) {
    const { status } = interfaceStatus(i);
    out.push(`%LINK-5-CHANGED: Interface ${i.name}, changed state to ${status}`);
    if (i.isUp) out.push(`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${i.name}, changed state to up`);
  }
  for (const line of out) i.device.log.push(line);
}

function setAdmin(s: Session, up: boolean): void {
  const i = iface(s);
  const wasUp = i.isUp;
  const wasAdmin = i.adminUp;
  i.adminUp = up;
  // `shutdown` clears an err-disabled state, so `no shutdown` afterwards brings the port back.
  if (!up) i.errDisabled = undefined;
  linkMessages(i, wasUp, wasAdmin);
}

/** Switchport settings typed on a port-channel are copied to its members, as IOS does. */
function synced(s: Session): void {
  requireSwitch(s).syncChannel(iface(s));
}

/** `interface range g0/1 - 2, g0/5`: every port in the list. */
function parseRange(d: Device, list: string): Interface[] {
  const out: Interface[] = [];
  for (const part of list.split(',')) {
    const m = /^(.*?)(\d+)\s*-\s*(\d+)$/.exec(part.trim());
    if (!m) {
      out.push(d.iface(part.trim()));
      continue;
    }
    const [, base = '', from = '', to = ''] = m;
    for (let n = Number(from); n <= Number(to); n++) out.push(d.iface(`${base}${n}`));
  }
  if (!out.length) throw new Error(INVALID_RANGE);
  return out;
}

const INVALID_RANGE = `Invalid input detected at '^' marker.`;

/** Parses the tail of `ip route <net> <mask> ...`: next hop, exit interface, or both, then an optional AD. */
function parseRouteTarget(d: IpDevice, network: string, mask: string, rest: string) {
  const prefix = parsePrefix(mask);
  ip(network);
  if (networkAddress(network, prefix) !== network) throw new Error('Inconsistent address and mask');
  const words = rest.split(/\s+/);
  let exitInterface: string | undefined;
  let nextHop: string | undefined;
  let ad = 1;
  for (const w of words) {
    if (isValidIp(w)) nextHop = w;
    else if (/^\d+$/.test(w)) ad = Number(w);
    else exitInterface = d.iface(w).name;
  }
  if (!nextHop && !exitInterface) throw new Error(`Invalid input detected at '^' marker.`);
  if (ad < 1 || ad > 255) throw new Error('Invalid distance');
  return { network, prefix, nextHop, exitInterface, ad };
}

const COMMANDS: Command[] = [
  // Mode navigation
  { syntax: 'enable', modes: ['user'], help: 'Turn on privileged commands', run: (s) => {
    const mgmt = (s.device as Partial<IosDevice>).mgmt;
    const needed = mgmt?.enableRequired;
    if (needed === undefined) {
      // Over telnet or SSH, IOS refuses enable until an enable password exists.
      if (s.remote) throw new Error('No password set');
      s.mode = 'privileged';
      return;
    }
    s.io.ask('Password: ', (pw) => {
      if (pw !== needed) return '% Bad secrets';
      s.mode = 'privileged';
      return '';
    }, true);
  } },
  { syntax: 'disable', modes: ['privileged'], help: 'Turn off privileged commands', run: (s) => void (s.mode = 'user') },
  { syntax: 'configure terminal', modes: ['privileged'], help: 'Enter configuration mode', run: (s) => {
    s.mode = 'config';
    return 'Enter configuration commands, one per line.  End with CNTL/Z.';
  } },
  { syntax: 'exit', modes: [...EXEC, ...CONFIG_MODES], help: 'Exit from the current mode', run: (s) => {
    if (s.mode === 'config-pmap-c') s.mode = 'config-pmap';
    else if (s.mode === 'config-archive-log-cfg') s.mode = 'config-archive';
    else if (s.mode !== 'config' && CONFIG_MODES.includes(s.mode)) s.mode = 'config';
    else if (s.mode === 'config') s.mode = 'privileged';
    else if (s.remote) s.closed = true;
    else return s.logOut();
  } },
  { syntax: 'logout', modes: EXEC, help: 'Exit from the EXEC', run: (s) => {
    if (s.remote) s.closed = true;
    else return s.logOut();
  } },
  { syntax: 'end', modes: CONFIG_MODES, help: 'Exit to privileged EXEC mode', run: (s) => void (s.mode = 'privileged') },
  { syntax: 'hostname <name>', modes: ['config'], help: 'Set system name', run: (s, [name]) => {
    const net = s.device.network;
    const clash = net?.find(name!);
    if (clash && clash !== s.device) throw new Error(`Hostname ${name} is already used by another device in this topology`);
    s.device.hostname = name ?? s.device.hostname;
  } },

  { syntax: 'no hostname', modes: ['config'], help: 'Back to the default name', run: (s) => {
    if (s.device instanceof IosDevice) s.device.hostname = s.device.defaultHostname;
  } },
  { syntax: 'no interface <name...>', modes: CONFIG_MODES, help: 'Delete a loopback or sub-interface', run: (s, [name]) => {
    const i = s.device.findIface(name!);
    if (!i) throw new Error(`Invalid interface ${name}`);
    if (i.kind !== 'loopback' && i.kind !== 'subinterface') throw new Error(`Physical interface ${i.name} cannot be deleted`);
    s.device.interfaces.splice(s.device.interfaces.indexOf(i), 1);
    if (s.currentInterface === i) s.currentInterface = undefined;
  } },

  // Connectivity tests
  { syntax: 'ping <ip>', modes: EXEC, help: 'Send echo messages (IPv4 or IPv6)', run: (s, [dst]) => iosPing(s, dst!, 5) },
  { syntax: 'ping ipv6 <ip>', modes: EXEC, help: 'Send IPv6 echo messages', run: (s, [dst]) => iosPing(s, dst!, 5, true) },
  { syntax: 'ping <ip> repeat <count>', modes: EXEC, help: 'Send <count> echo messages', run: (s, [dst, count]) => {
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > 1000) throw new Error('Invalid repeat count');
    return iosPing(s, dst!, n);
  } },
  { syntax: 'traceroute <ip>', modes: EXEC, help: 'Trace route to destination (IPv4, IPv6 or a name)', run: (s, [dst]) => {
    const t = target(s, dst!);
    if ('error' in t) return t.error;
    const result = requireIp(s).tracerouteAny(t.address);
    s.device.network?.run();
    return t.banner + formatIosTraceroute(result);
  } },

  // Global routing config
  { syntax: 'ip route <network> <mask> <via...>', modes: ['config'], help: 'Static route: next hop and/or exit interface [distance]', run: (s, [net, mask, rest]) => {
    // On a switch IOS accepts static routes but ignores them until `ip routing` is on.
    const d = requireIp(s);
    d.addStaticRoute(parseRouteTarget(d, net!, mask!, rest!));
  } },
  { syntax: 'no ip route <network> <mask> <via...>', modes: ['config'], help: 'Remove a static route', run: (s, [net, mask, rest]) => {
    const d = requireIp(s);
    d.removeStaticRoute(parseRouteTarget(d, net!, mask!, rest!));
  } },
  { syntax: 'ip routing', modes: ['config'], help: 'Enable IP routing (Layer 3 switch)', run: (s) => void (requireSwitch(s).ipRouting = true) },
  { syntax: 'no ip routing', modes: ['config'], help: 'Disable IP routing', run: (s) => void (requireSwitch(s).ipRouting = false) },
  { syntax: 'ip default-gateway <ip>', modes: ['config'], help: 'Default gateway when not routing', run: (s, [gw]) => void (requireSwitch(s).defaultGateway = ip(gw)) },
  { syntax: 'no ip default-gateway', modes: ['config'], help: 'Remove the default gateway', run: (s) => void (requireSwitch(s).defaultGateway = undefined) },

  // VLANs
  { syntax: 'vlan <id>', modes: ['config', 'config-vlan'], help: 'Create or modify a VLAN', run: (s, [id]) => {
    const sw = requireSwitch(s);
    const n = vlanId(id);
    if (!sw.vlans.has(n)) sw.vlans.set(n, `VLAN${String(n).padStart(4, '0')}`);
    s.currentVlan = n;
    s.mode = 'config-vlan';
  } },
  { syntax: 'no vlan <id>', modes: ['config'], help: 'Delete a VLAN', run: (s, [id]) => {
    const n = vlanId(id);
    if (n === 1) throw new Error('Default VLAN 1 may not be deleted.');
    requireSwitch(s).vlans.delete(n);
  } },
  { syntax: 'name <name>', modes: ['config-vlan'], help: 'Name the VLAN', run: (s, [name]) => {
    if (s.currentVlan !== undefined && name) requireSwitch(s).vlans.set(s.currentVlan, name);
  } },

  // Interfaces
  { syntax: 'interface <name...>', modes: CONFIG_MODES, help: 'Select an interface to configure', run: (s, [name]) => {
    const i = s.device.configureInterface(name ?? '');
    s.currentInterface = i;
    s.currentRange = undefined;
    s.mode = i.kind === 'subinterface' ? 'config-subif' : 'config-if';
  } },
  { syntax: 'interface range <list...>', modes: CONFIG_MODES, help: 'Configure several interfaces at once (g0/1 - 4)', run: (s, [list]) => {
    const range = parseRange(s.device, list!);
    s.currentRange = range;
    s.currentInterface = range[0];
    s.mode = 'config-if-range';
  } },
  { syntax: 'shutdown', modes: IF_MODES, help: 'Shut down the interface', run: (s) => setAdmin(s, false) },
  { syntax: 'no shutdown', modes: IF_MODES, help: 'Enable the interface', run: (s) => setAdmin(s, true) },
  { syntax: 'description <text...>', modes: IF_MODES, help: 'Interface description', run: (s, [text]) => void (iface(s).description = text) },
  { syntax: 'no description', modes: IF_MODES, help: 'Remove the description', run: (s) => void (iface(s).description = undefined) },
  { syntax: 'ip address <ip> <mask>', modes: IF_MODES, help: 'Set the IPv4 address and mask', run: (s, [addr, mask]) => {
    const d = requireIp(s);
    const i = iface(s);
    if (i.kind === 'physical' && s.device instanceof Switch) throw new Error(`Invalid input detected at '^' marker. (use an SVI: interface vlan <id>)`);
    if (i.kind === 'subinterface' && i.encapVlan === undefined) {
      throw new Error('Configuring IP routing on a LAN subinterface is only allowed if that subinterface is already configured as part of an IEEE 802.10, IEEE 802.1Q, or ISL vLAN.');
    }
    d.setIp(i, ip(addr), parsePrefix(mask!));
  } },
  { syntax: 'no ip address', modes: IF_MODES, help: 'Remove the IPv4 address', run: (s) => {
    const i = iface(s);
    if (i.dhcpClient && s.device instanceof Router) s.device.disableDhcpClient(i);
    i.ip = undefined;
  } },
  { syntax: 'encapsulation dot1q <vlan>', modes: ['config-subif'], help: 'IEEE 802.1Q VLAN tag for this sub-interface', run: (s, [v]) => {
    Object.assign(iface(s), { encapVlan: vlanId(v), encapNative: false });
  } },
  { syntax: 'encapsulation dot1q <vlan> native', modes: ['config-subif'], help: 'Untagged (native) VLAN for this sub-interface', run: (s, [v]) => {
    Object.assign(iface(s), { encapVlan: vlanId(v), encapNative: true });
  } },
  { syntax: 'switchport mode <mode>', modes: L2_IF_MODES, help: 'access | trunk', choices: ['access', 'trunk'], run: (s, [mode]) => {
    requireSwitch(s);
    const m = mode?.toLowerCase();
    if (m !== undefined && 'access'.startsWith(m)) iface(s).mode = 'access';
    else if (m !== undefined && 'trunk'.startsWith(m)) iface(s).mode = 'trunk';
    else throw new Error('Invalid input detected');
    synced(s);
  } },
  { syntax: 'switchport access vlan <id>', modes: L2_IF_MODES, help: 'Set the access VLAN', run: (s, [id]) => {
    const sw = requireSwitch(s);
    const n = vlanId(id);
    iface(s).accessVlan = n;
    synced(s);
    if (!sw.vlans.has(n)) {
      sw.vlans.set(n, `VLAN${String(n).padStart(4, '0')}`);
      return `% Access VLAN does not exist. Creating vlan ${n}`;
    }
  } },
  { syntax: 'switchport trunk native vlan <id>', modes: L2_IF_MODES, help: 'Set the native VLAN', run: (s, [id]) => {
    requireSwitch(s);
    iface(s).nativeVlan = vlanId(id);
    synced(s);
  } },
  { syntax: 'switchport trunk allowed vlan <list>', modes: L2_IF_MODES, help: 'Set allowed VLANs (e.g. 10,20-30 | all | none)', run: (s, [list]) => {
    requireSwitch(s);
    const l = list!.toLowerCase();
    iface(s).allowedVlans = l === 'all' ? 'all' : l === 'none' ? new Set() : parseVlanList(list!);
    synced(s);
  } },
  { syntax: 'switchport trunk allowed vlan add <list>', modes: L2_IF_MODES, help: 'Add VLANs to the allowed list', run: (s, [list]) => {
    requireSwitch(s);
    const i = iface(s);
    if (i.allowedVlans !== 'all') i.allowedVlans = new Set([...i.allowedVlans, ...parseVlanList(list!)]);
    synced(s);
  } },
  { syntax: 'switchport trunk allowed vlan remove <list>', modes: L2_IF_MODES, help: 'Remove VLANs from the allowed list', run: (s, [list]) => {
    requireSwitch(s);
    const i = iface(s);
    const current = i.allowedVlans === 'all' ? new Set(Array.from({ length: 4094 }, (_, k) => k + 1)) : i.allowedVlans;
    for (const v of parseVlanList(list!)) current.delete(v);
    i.allowedVlans = current;
    synced(s);
  } },

  // Show commands
  { syntax: 'show running-config', modes: ['privileged'], help: 'Current operating configuration', run: (s) => runningConfig(requireIp(s)) },
  { syntax: 'show ip interface <name...>', modes: EXEC, help: 'brief | <interface>: IP settings, ACLs and NAT', choices: ['brief'], run: (s, [name]) => {
    if (name && 'brief'.startsWith(name.toLowerCase())) return showIpIntBrief(s.device);
    return showIpInterface(s.device.iface(name!));
  } },
  { syntax: 'show ip route <filter>', modes: EXEC, help: 'connected | static | ospf', choices: ['connected', 'static', 'ospf'], run: (s, [f]) => {
    const codes: Record<string, string[]> = { connected: ['C', 'L'], static: ['S'], ospf: ['O'] };
    const key = Object.keys(codes).find((k) => k.startsWith(f!.toLowerCase()));
    if (!key) throw new Error(`Invalid input detected at '^' marker.`);
    return showIpRoute(requireIp(s), codes[key]);
  } },
  { syntax: 'show ip route', modes: EXEC, help: 'IP routing table', run: (s) => showIpRoute(requireIp(s)) },
  { syntax: 'show ip arp', modes: EXEC, help: 'ARP table', run: (s) => showArp(requireIp(s)) },
  { syntax: 'show arp', modes: EXEC, help: 'ARP table', run: (s) => showArp(requireIp(s)) },
  { syntax: 'show vlan brief', modes: EXEC, help: 'VLAN summary', run: (s) => showVlanBrief(requireSwitch(s)) },
  { syntax: 'show mac address-table', modes: EXEC, help: 'MAC address table', run: (s) => showMacTable(requireSwitch(s)) },
  { syntax: 'show interfaces trunk', modes: EXEC, help: 'Trunk ports', run: (s) => showTrunks(requireSwitch(s)) },
  { syntax: 'show interfaces <name> switchport', modes: EXEC, help: 'Switchport settings for one port', run: (s, [name]) => {
    const sw = requireSwitch(s);
    return showInterfacesSwitchport(sw, sw.iface(name!));
  } },
  { syntax: 'show logging', modes: EXEC, help: 'Console log messages', run: (s) => showLogging(s.device) },
  ...OSPF_COMMANDS,
  ...SERVICE_COMMANDS,
  ...SWITCHING_COMMANDS,
  ...IPV6_COMMANDS,
  ...MANAGEMENT_COMMANDS,
  ...HSRP_COMMANDS,
  ...FHRP_COMMANDS,
  ...FILE_COMMANDS,
  ...RELOAD_COMMANDS,
  ...L2_SECURITY_COMMANDS,
  ...L2_TRAFFIC_COMMANDS,
  ...QOS_COMMANDS,
  ...AAA_COMMANDS,
  ...SNMP_COMMANDS,
  ...DNS_COMMANDS,
  ...TCP_COMMANDS,
  ...ARCHIVE_COMMANDS,
];

/** An IPv6 address, an IPv4 address, or a host name to resolve first. */
function target(s: Session, dst: string): { address: string; banner: string } | { error: string } {
  if (dst.includes(':')) {
    if (!isValidIpv6(dst)) throw new Error(INVALID_RANGE);
    return { address: normaliseIpv6(dst), banner: '' };
  }
  if (/^[\d.]+$/.test(dst)) return { address: ip(dst), banner: '' };
  return resolveHost(s, dst);
}

function iosPing(s: Session, dst: string, count: number, v6 = false): string {
  if (v6 && !dst.includes(':')) throw new Error(INVALID_RANGE);
  const t = target(s, dst);
  if ('error' in t) return t.error;
  const results = requireIp(s).pingAny(t.address, count);
  s.device.network?.run();
  return t.banner + formatIosPing(t.address.includes(':') ? t.address.toUpperCase() : t.address, results);
}
