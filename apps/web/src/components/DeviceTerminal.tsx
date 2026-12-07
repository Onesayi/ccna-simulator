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
    const history: string[] = [];
    let cursor = 0;
    let line = '';
    const prompt = () => term.write(shell.prompt);
    const replaceLine = (next: string) => {
      term.write('\b \b'.repeat(line.length));
      line = next;
      term.write(line);
    };
    term.writeln(`Connected to ${device.hostname}. Type ? for help, Tab to complete a command.`);
    term.writeln('');
    prompt();

    // Output the device produces on its own: a scheduled reload booting, a remote session closing.
    let executing = false;
    const show = (out: string) => {
      if (!out) return;
      term.write('\r\n');
      term.writeln(out);
      prompt();
      term.write(line);
    };
    const unsubscribe = own ? () => {} : useNetwork.subscribe((s, prev) => {
      if (s.breaks !== prev.breaks) {
        line = '';
        show(shell.sendBreak?.() ?? '');
      } else if (s.version !== prev.version && !executing) {
        show(shell.drain?.() ?? '');
      }
    });
    // Ctrl+Break (or Pause) sends a break, as a terminal emulator does on a console cable.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === 'keydown' && (e.key === 'Pause' || e.key === 'Cancel')) {
        if (own) {
          line = '';
          show(own.sendBreak?.() ?? '');
        } else useNetwork.getState().sendBreak();
        return false;
      }
      return true;
    });

    // While IOS "translates" a mistyped command it ignores the keyboard for a moment.
    let busy = false;
    const sub = term.onData((data) => {
      if (busy) return;
      if (data === '\r') {
        term.write('\r\n');
        if (line.trim() && !shell.masked) history.push(line);
        cursor = history.length;
        executing = true;
        const out = shell.execute(line);
        changed();
        executing = false;
        line = '';
        const slow = SLOW_OUTPUTS.map((s) => ({ m: s.pattern.exec(out), pauseMs: s.pauseMs })).find((s) => s.m);
        if (slow?.m) {
          const [, first, rest] = slow.m;
          busy = true;
          term.writeln(first!);
          window.setTimeout(() => {
            busy = false;
            term.writeln(rest!);
            prompt();
          }, slow.pauseMs);
          return;
        }
        if (out) term.writeln(out);
        prompt();
      } else if (data === '\u007f') {
        if (line.length) {
          line = line.slice(0, -1);
          if (!shell.masked) term.write('\b \b');
        }
      } else if (data === '\u001b[A') {
        if (cursor > 0) replaceLine(history[--cursor] ?? '');
      } else if (data === '\u001b[B') {
        if (cursor < history.length) replaceLine(history[++cursor] ?? '');
      } else if (data === '\u0003' || data === '\u001a') {
        // Ctrl+C / Ctrl+Z: drop the line, and leave config mode like IOS "end".
        term.write('^C\r\n');
        if (data === '\u001a' && shell.prompt.includes('(config')) shell.execute('end');
        line = '';
        prompt();
      } else if (data === '?' && shell.instantHelp) {
        // IOS shows help as soon as "?" is typed, without Enter.
        term.write('?\r\n');
        const out = shell.execute(`${line}?`);
        if (out) term.writeln(out);
        prompt();
        term.write(line);
      } else if (data === '\t') {
        // IOS Tab: finish the keyword being typed, or reprint the line when it is ambiguous or unknown.
        if (shell.masked) return;
        const done = shell.complete?.(line);
        if (done === undefined) return;
        if (done !== line && done.startsWith(line)) {
          term.write(done.slice(line.length));
          line = done;
        } else if (done !== line) {
          replaceLine(done);
        } else {
          term.write('\r\n');
          prompt();
          term.write(line);
        }
      } else if (data >= ' ' && !data.startsWith('\u001b')) {
        line += data;
        // Passwords are typed blind, as on a real console.
        if (!shell.masked) term.write(data);
      }
    });
    return () => {
      unsubscribe();
      resize.disconnect();
      sub.dispose();
      term.dispose();
    };
  }, [device, own, onCommand]);

  return <div ref={host} className="terminal" />;
}
