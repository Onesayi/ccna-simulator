import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import type { Device, Shell } from '@ccna-sim/engine';
import { useNetwork } from '../state/network';

/**
 * Output that stands for a wait: a name lookup that found nothing ("Translating...", then the error),
 * or a TCP connection whose SYNs went unanswered ("Trying...", then the timeout). The terminal prints
 * the first part, pauses, then prints the rest, so the wait is felt without lasting the real 30 seconds.
 */
const SLOW_OUTPUTS: { pattern: RegExp; pauseMs: number }[] = [
  { pattern: /^(Translating "[^"\n]*"\.\.\.domain server \([^\n]*\))\n(% (?:Unknown command|Unrecognized host)[\s\S]*)$/, pauseMs: 1500 },
  { pattern: /^([\s\S]*Trying [^\n]*\.\.\. ?)\n(% Connection timed out[\s\S]*)$/, pauseMs: 3000 },
];

/** What a console keeps while it is closed, so reopening a device shows where you left off. */
interface ConsoleSession {
  /** Everything written to the screen, replayed into the new terminal when the console reopens. */
  log: string;
  history: string[];
  /** The half-typed command line. */
  line: string;
  /** The terminal now showing this session, if its console is open. */
  term?: Terminal;
  /** True while slow output (a failed name lookup, a timed-out connection) is still printing. */
  busy: boolean;
}

/** Keep about this much scrollback per device (xterm's own scrollback is 1000 lines). */
const MAX_LOG = 200_000;

/** One session per shell: each device keeps its own screen, like separate console windows. */
const sessions = new WeakMap<Shell, ConsoleSession>();

/**
 * An xterm.js console bound to one device: the IOS CLI for routers and switches, a command prompt for PCs.
 * By default it uses the sandbox or lab network's shell; the PBQ trainer passes its own `shell` and `onCommand`.
 */
export function DeviceTerminal({ device, shell: own, onCommand }: { device: Device; shell?: Shell; onCommand?: () => void }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const { shellFor, touch } = useNetwork.getState();
    const shell = own ?? shellFor(device);
    const changed = onCommand ?? touch;
    const term = new Terminal({ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12, cursorBlink: true, convertEol: true });
    // Size the terminal to its panel so long IOS lines wrap instead of running off the edge.
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    fit.fit();
    const resize = new ResizeObserver(() => fit.fit());
    resize.observe(host.current!);
    term.focus();
    // Every write also goes to the device's session log, so switching away and back keeps the screen.
    const existing = sessions.get(shell);
    const session: ConsoleSession = existing ?? { log: '', history: [], line: '', busy: false };
    sessions.set(shell, session);
    session.term = term;
    const write = (text: string) => {
      session.log += text;
      if (session.log.length > MAX_LOG) {
        // Trim at a line break so the replay does not start mid-line.
        const cut = session.log.indexOf('\n', session.log.length - MAX_LOG);
        session.log = session.log.slice(cut + 1);
      }
      session.term?.write(text);
    };
    const writeln = (text: string) => write(`${text}\r\n`);
    const { history } = session;
    let cursor = history.length;
    const prompt = () => write(shell.prompt);
    const replaceLine = (next: string) => {
      write('\b \b'.repeat(session.line.length));
      session.line = next;
      write(session.line);
    };
    if (existing) {
      term.write(existing.log);
    } else {
      writeln(`Connected to ${device.hostname}. Type ? for help, Tab to complete a command.`);
      writeln('');
      prompt();
    }

    // Output the device produces on its own: a scheduled reload booting, a remote session closing.
    let executing = false;
    const show = (out: string) => {
      if (!out) return;
      write('\r\n');
      writeln(out);
      prompt();
      write(session.line);
    };
    const unsubscribe = own ? () => {} : useNetwork.subscribe((s, prev) => {
      if (s.breaks !== prev.breaks) {
        session.line = '';
        show(shell.sendBreak?.() ?? '');
      } else if (s.version !== prev.version && !executing) {
        show(shell.drain?.() ?? '');
      }
    });
    // Ctrl+Break (or Pause) sends a break, as a terminal emulator does on a console cable.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === 'keydown' && (e.key === 'Pause' || e.key === 'Cancel')) {
        if (own) {
          session.line = '';
          show(own.sendBreak?.() ?? '');
        } else useNetwork.getState().sendBreak();
        return false;
      }
      return true;
    });

    // While IOS "translates" a mistyped command it ignores the keyboard for a moment.
    const sub = term.onData((data) => {
      if (session.busy) return;
      if (data === '\r') {
        write('\r\n');
        if (session.line.trim() && !shell.masked) history.push(session.line);
        cursor = history.length;
        executing = true;
        const out = shell.execute(session.line);
        changed();
        executing = false;
        session.line = '';
        const slow = SLOW_OUTPUTS.map((s) => ({ m: s.pattern.exec(out), pauseMs: s.pauseMs })).find((s) => s.m);
        if (slow?.m) {
          const [, first, rest] = slow.m;
          session.busy = true;
          writeln(first!);
          window.setTimeout(() => {
            session.busy = false;
            writeln(rest!);
            prompt();
          }, slow.pauseMs);
          return;
        }
        if (out) writeln(out);
        prompt();
      } else if (data === '\u007f') {
        if (session.line.length) {
          session.line = session.line.slice(0, -1);
          if (!shell.masked) write('\b \b');
        }
      } else if (data === '\u001b[A') {
        if (cursor > 0) replaceLine(history[--cursor] ?? '');
      } else if (data === '\u001b[B') {
        if (cursor < history.length) replaceLine(history[++cursor] ?? '');
      } else if (data === '\u0003' || data === '\u001a') {
        // Ctrl+C / Ctrl+Z: drop the line, and leave config mode like IOS "end".
        write('^C\r\n');
        if (data === '\u001a' && shell.prompt.includes('(config')) shell.execute('end');
        session.line = '';
        prompt();
      } else if (data === '?' && shell.instantHelp) {
        // IOS shows help as soon as "?" is typed, without Enter.
        write('?\r\n');
        const out = shell.execute(`${session.line}?`);
        if (out) writeln(out);
        prompt();
        write(session.line);
      } else if (data === '\t') {
        // IOS Tab: finish the keyword being typed, or reprint the line when it is ambiguous or unknown.
        if (shell.masked) return;
        const done = shell.complete?.(session.line);
        if (done === undefined) return;
        if (done !== session.line && done.startsWith(session.line)) {
          write(done.slice(session.line.length));
          session.line = done;
        } else if (done !== session.line) {
          replaceLine(done);
        } else {
          write('\r\n');
          prompt();
          write(session.line);
        }
      } else if (data >= ' ' && !data.startsWith('\u001b')) {
        session.line += data;
        // Passwords are typed blind, as on a real console.
        if (!shell.masked) write(data);
      }
    });
    // Output the device produced while its console was closed.
    if (existing && !own) show(shell.drain?.() ?? '');
    return () => {
      if (session.term === term) session.term = undefined;
      unsubscribe();
      resize.disconnect();
      sub.dispose();
      term.dispose();
    };
  }, [device, own, onCommand]);

  return <div ref={host} className="terminal" />;
}
