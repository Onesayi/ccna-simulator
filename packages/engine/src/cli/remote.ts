import type { Device } from '../devices/device';
import { IosDevice } from '../devices/ios-device';
import type { ConnectResult, IpDevice } from '../devices/ip-device';
import type { Tcb } from '../core/tcp';
import type { Transport } from '../services/management';

/** Anything a terminal can drive: the IOS CLI, the PC command prompt, or a login prompt. */
export interface Shell {
  readonly prompt: string;
  /** True while the shell waits for a password, so the terminal does not echo keystrokes. */
  readonly masked?: boolean;
  /** True when `?` shows help at once (an IOS prompt, not a login prompt or a PC). */
  readonly instantHelp?: boolean;
  /** Set when a remote session ends with `exit`, so the shell that opened it takes over again. */
  readonly closed?: boolean;
  execute(line: string): string;
  /**
   * Tab: the line with its last word completed. Returns the line unchanged when the word is
   * ambiguous or unknown (IOS reprints it), or undefined when this shell has no completion.
   */
  complete?(line: string): string | undefined;
  /** Output that arrived on its own since the last command (a device reload, a remote session closing). */
  drain?(): string;
  /** The terminal's Break key (Ctrl+Break). */
  sendBreak?(): string;
}

/** A question the shell is waiting on, such as `Password:`. The next line typed is the answer. */
export interface Pending {
  prompt: string;
  masked?: boolean;
  /** Keep leading spaces (lines of a file being typed in). */
  raw?: boolean;
  answer(line: string): string;
}

/** Opens the CLI of the device logged into, at user EXEC or (privilege 15) privileged EXEC. */
export type OpenSession = (device: IosDevice, privilege: number, user?: string) => Shell;

/**
 * The TCP connection under a Telnet or SSH session. Every line typed travels to the server as a
 * data segment and the output comes back the same way, so a capture shows a Telnet session (and
 * its password) in clear text and an SSH session as encrypted records. The session itself does
 * not depend on the segments arriving.
 */
export class SessionLink {
  constructor(
    readonly client: IpDevice,
    readonly conn: ConnectResult,
    readonly app: 'telnet' | 'ssh',
  ) {}

  /** The server's side of the connection. */
  private server(): { device: IosDevice; tcb: Tcb } | undefined {
    const c = this.conn.conn;
    const device = c && deviceAt(this.client, c.remote);
    const tcb = c && device?.tcp.find(c.remote, c.remotePort, c.local, c.localPort);
    return device && tcb ? { device, tcb } : undefined;
  }

  /** Keystrokes from the client (a line and its Enter). */
  typed(text: string): void {
    this.client.tcpSend(this.conn, { app: this.app, text: `${text}\r\n` });
    this.client.network?.run();
  }

  /** Output (and the next prompt) from the server. */
  printed(text: string): void {
    const s = this.server();
    if (!s || !text) return;
    s.device.tcpSend(s.tcb, { app: this.app, text });
    this.client.network?.run();
  }

  /** The server ends the session (`exit`): it sends the first FIN. */
  closeFromServer(): void {
    const s = this.server();
    if (s) s.device.tcpClose(s.tcb);
    else this.client.tcpClose(this.conn);
    // The server may be gone (reloaded): drop whatever the client still holds.
    const c = this.conn.conn;
    if (c && this.client.tcp.find(c.local, c.localPort, c.remote, c.remotePort)) this.client.tcp.forget(c);
  }
}

/**
 * What a shell is in the middle of: a question it asked, or a telnet/SSH session it opened. While
 * either is active, every line typed goes here instead of to the shell itself.
 */
export class Interaction {
  pending?: Pending;
  /** A telnet or SSH session; `onClose` runs when it ends (AAA accounting stop). */
  remote?: { shell: Shell; host: string; onClose?: () => void; link?: SessionLink };
  /** The connection under a login that has not finished yet. */
  link?: SessionLink;

  get active(): boolean {
    return this.pending !== undefined || this.remote !== undefined;
  }

  get prompt(): string | undefined {
    return this.remote ? this.remote.shell.prompt : this.pending?.prompt;
  }

  get masked(): boolean {
    return this.remote ? Boolean(this.remote.shell.masked) : Boolean(this.pending?.masked);
  }

  get instantHelp(): boolean {
    return this.remote ? Boolean(this.remote.shell.instantHelp) : !this.pending;
  }

  /** Tab inside a telnet or SSH session goes to the far end; a password prompt completes nothing. */
  complete(line: string): string | undefined {
    return this.remote ? this.remote.shell.complete?.(line) : undefined;
  }

  ask(prompt: string, answer: (line: string) => string, masked = false, raw = false): void {
    this.pending = { prompt, masked, raw, answer };
  }

  /** Ends the remote session: the far end closes the connection. */
  private endRemote(): void {
    this.remote?.onClose?.();
    this.remote?.link?.closeFromServer();
    this.remote = undefined;
  }

  /** A telnet or SSH session whose far end went away on its own (the device reloaded). */
  drain(): string {
    if (!this.remote) return '';
    const { shell, host } = this.remote;
    const inner = shell.drain?.() ?? '';
    if (!shell.closed) return inner;
    this.endRemote();
    return [inner, `[Connection to ${host} closed by foreign host]`].filter(Boolean).join('\n');
  }

  execute(line: string): string {
    if (this.remote) {
      const { shell, host, link } = this.remote;
      link?.typed(line);
      const out = shell.execute(line);
      if (!shell.closed) {
        link?.printed(`${out ? `${out}\r\n` : ''}${shell.prompt}`);
        return out;
      }
      link?.printed(out);
      this.endRemote();
      return [out, `\n[Connection to ${host} closed by foreign host]`].filter(Boolean).join('\n');
    }
    const p = this.pending!;
    this.pending = undefined;
    const link = this.link;
    link?.typed(line);
    const out = p.answer(p.raw ? line.replace(/\r$/, '') : line.trim());
    if (link && this.link === link) {
      // Still logging in: the server's answer and its next prompt.
      if (!this.pending && !this.remote) {
        this.link = undefined;
        link.printed(out);
        link.closeFromServer();
      } else link.printed(`${out ? `${out}\r\n` : ''}${this.prompt ?? ''}`);
    }
    return out;
  }
}

/** The router or switch that owns `ip`, if any. */
export function deviceAt(from: Device, ip: string): IosDevice | undefined {
  return [...(from.network?.devices.values() ?? [])].find((d): d is IosDevice => d instanceof IosDevice && d.ownsIp(ip));
}

/**
 * The login after a telnet or SSH connection opened: asks for a username and password as the far
 * end's VTY lines demand, then hands every further line to a session on that device. Returns the
 * text to print now; the prompts follow through `io`.
 */
export function beginLogin(io: Interaction, from: IpDevice, host: string, protocol: Transport, username: string | undefined, open: OpenSession, conn?: ConnectResult): string {
  // Telnet prints the login exchange a couple of lines below "Open"; SSH goes straight to the prompt.
  const lead = protocol === 'telnet' ? '\n\n' : '';
  const target = deviceAt(from, host);
  const closed = `\n[Connection to ${host} closed by foreign host]`;
  const link = conn?.conn ? new SessionLink(from, conn, protocol) : undefined;
  // The session is over before it started: the server says why and closes the connection.
  const refuse = (text: string): string => {
    link?.printed(text);
    link?.closeFromServer();
    return text;
  };
  if (!target) return refuse(`${lead}${closed.trimStart()}`);
  const mgmt = target.mgmt;
  const finish = (user: string | undefined, password: string | undefined): string => {
    const result = target.login('vty', protocol, user, password);
    if (!result.ok) return `${result.reason}\n${closed}`;
    const onClose = target.aaa.newModel ? () => target.aaa.account('stop', user) : undefined;
    io.remote = { shell: open(target, result.privilege, user), host, onClose, link };
    io.link = undefined;
    return '';
  };
  const steps = target.loginPrompts('vty', protocol);
  const lineOnly = !target.aaa.newModel && mgmt.vty.login === 'line';
  if (protocol === 'telnet' && lineOnly && mgmt.vty.password === undefined) return refuse(`${lead}Password required, but none set\n${closed}`);
  const askPassword = (user: string | undefined) => io.ask('Password: ', (pw) => finish(user, pw), true);
  if (!steps.length) {
    const out = finish(username, undefined);
    if (!io.remote) return refuse(`${lead}${out}`);
    io.remote.link?.printed(io.remote.shell.prompt);
    return `${lead}${out}`;
  }
  io.link = link;
  if (steps[0] === 'username') {
    io.ask('Username: ', (user) => {
      askPassword(user);
      return '';
    });
  } else askPassword(username);
  const banner = protocol === 'telnet' ? `${lead}User Access Verification\n` : '';
  link?.printed(`${banner}\r\n${io.prompt ?? ''}`);
  return banner;
}

/** Parses `ssh -l <user> [-v 2] <ip>`. */
export function parseSsh(args: string[]): { user?: string; host?: string } {
  let user: string | undefined;
  let host: string | undefined;
  for (let k = 0; k < args.length; k++) {
    const a = args[k]!;
    if (a === '-l') user = args[++k];
    else if (a === '-v' || a === '-p' || a === '-c' || a === '-m') k++;
    else host = a;
  }
  return { user, host };
}
