import { IosDevice, type ScheduledReload } from '../devices/ios-device';
import { Router } from '../devices/router';
import { Switch } from '../devices/switch';
import { EXEC, INVALID, requireIos, type Command, type Session } from './common';
import { configFile } from './commands-files';

/**
 * Reloading: `reload`, `reload in`/`at`/`cancel`, `show reload`, the configuration register and
 * `boot system`. The reload itself happens in `IosDevice.reload`; the session prints the boot.
 */

const MINUTE = 60_000;
/** IOS refuses to schedule a reload more than 24 days out. */
const MAX_DELAY_MS = 24 * 24 * 60 * MINUTE;

/** Saves the running configuration to NVRAM, as `copy running-config startup-config` does. */
export function saveConfig(d: IosDevice): void {
  d.startupConfig = configFile(d);
  d.configDirty = false;
}

/** "5" (minutes) or "1:30" (hours and minutes) after `reload in`. */
function parseDelay(text: string): number {
  const m = /^(?:(\d{1,3}):)?(\d{1,3})$/.exec(text);
  if (!m) throw new Error(INVALID);
  const hours = m[1] ? Number(m[1]) : 0;
  const minutes = Number(m[2]);
  if (m[1] && minutes > 59) throw new Error(INVALID);
  const ms = (hours * 60 + minutes) * MINUTE;
  if (ms <= 0 || ms > MAX_DELAY_MS) throw new Error('Reload must be scheduled no more than 24 days ahead');
  return ms;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** `reload at hh:mm [day month | month day] [reason]`: the delay until then on the device clock (local time). */
function delayUntil(d: IosDevice, hhmm: string, rest: string[]): { ms: number; reason: string[] } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(INVALID);
  const zone = d.ntp.zoneOffsetMs;
  const nowLocal = new Date(d.ntp.time + zone);
  const target = new Date(nowLocal);
  target.setUTCHours(Number(m[1]), Number(m[2]), 0, 0);
  let reason = rest;
  const [a = '', b = ''] = rest;
  const month = (w: string) => MONTHS.findIndex((x) => w.toLowerCase().startsWith(x));
  const date = /^\d{1,2}$/.test(a) && month(b) >= 0 ? [Number(a), month(b)] : /^\d{1,2}$/.test(b) && month(a) >= 0 ? [Number(b), month(a)] : undefined;
  if (date) {
    target.setUTCMonth(date[1]!, date[0]);
    if (target <= nowLocal) target.setUTCFullYear(target.getUTCFullYear() + 1);
    reason = rest.slice(2);
  } else if (target <= nowLocal) target.setUTCDate(target.getUTCDate() + 1);
  const ms = target.getTime() - nowLocal.getTime();
  if (ms > MAX_DELAY_MS) throw new Error('Reload must be scheduled no more than 24 days ahead');
  return { ms, reason };
}

/** "4 minutes and 59 seconds", "1 hour and 30 minutes". */
function span(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const parts: [number, string][] = [
    [Math.floor(total / 86_400), 'day'],
    [Math.floor(total / 3600) % 24, 'hour'],
    [Math.floor(total / 60) % 60, 'minute'],
    [total % 60, 'second'],
  ];
  const shown = parts.filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}${n === 1 ? '' : 's'}`);
  if (!shown.length) return '0 seconds';
  return shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

function who(s: Session): string {
  return s.remote ? 'vty0' : 'console';
}

/** "Reload scheduled for 10:20:00 UTC Mon Mar 1 1993 (in 5 minutes) by console". */
function describeSchedule(d: IosDevice, r: ScheduledReload): string {
  const now = d.network?.scheduler.now ?? 0;
  const lines = [`Reload scheduled for ${d.ntp.format(d.ntp.time + (r.at - now))} (in ${span(r.at - now)}) by ${r.by}`];
  if (r.reason) lines.push(`Reload reason: ${r.reason}`);
  return lines.join('\n');
}

/**
 * The questions `reload` asks: save a modified configuration, then confirm. `go` runs once the
 * answers allow it and returns what to print.
 */
function confirmReload(s: Session, d: IosDevice, go: () => string, before = ''): string {
  const confirm = (): void =>
    s.io.ask('Proceed with reload? [confirm]', (answer) => {
      const a = answer.toLowerCase();
      return a === '' || a === 'y' || a === 'yes' ? go() : '';
    });
  if (!d.configDirty) {
    confirm();
    return before;
  }
  const save = (answer: string): string => {
    const a = answer.toLowerCase();
    if (a === 'yes' || a === 'y') {
      saveConfig(d);
      confirm();
      return ['Building configuration...\n[OK]', before].filter(Boolean).join('\n');
    }
    if (a === 'no' || a === 'n') {
      confirm();
      return before;
    }
    s.io.ask('System configuration has been modified. Save? [yes/no]: ', save);
    return "% Please answer 'yes' or 'no'.";
  };
  s.io.ask('System configuration has been modified. Save? [yes/no]: ', save);
  return '';
}

function schedule(s: Session, ms: number, reason: string[]): string {
  const d = requireIos(s);
  const now = d.network?.scheduler.now ?? 0;
  const pending: ScheduledReload = { at: now + ms, by: who(s), reason: reason.join(' ') || undefined };
  // IOS prints the schedule after the save question and before asking to proceed.
  return confirmReload(
    s,
    d,
    () => {
      d.scheduledReload = pending;
      return '';
    },
    describeSchedule(d, pending),
  );
}

function configRegister(text: string): number {
  if (!/^0x[0-9a-f]{1,4}$/i.test(text)) throw new Error(INVALID);
  return parseInt(text, 16);
}

/** `show version`: software, uptime, why it last reloaded, the image and the configuration register. */
function showVersion(d: IosDevice): string {
  const now = d.network?.scheduler.now ?? 0;
  const uptime = Math.max(60_000, now - d.bootedAt);
  const ports = d.interfaces.filter((i) => i.kind === 'physical').length;
  const register = IosDevice.register(d.configRegister);
  const next = d.nextConfigRegister !== d.configRegister ? ` (will be ${IosDevice.register(d.nextConfigRegister)} at next reload)` : '';
  return [
    d.software,
    'Technical Support: http://www.cisco.com/techsupport',
    'Copyright (c) 1986-2016 by Cisco Systems, Inc.',
    '',
    'ROM: System Bootstrap, Version 15.0(1r)M15, RELEASE SOFTWARE (fc1)',
    '',
    `${d.hostname} uptime is ${span(uptime).replace(/,? and \d+ seconds?$/, '').replace(/^\d+ seconds?$/, '1 minute')}`,
    `System returned to ROM by ${d.lastReloadReason === 'power-on' ? 'power-on' : 'reload'}`,
    `System image file is "flash:${d.bootImage ?? d.imageName}"`,
    `Last reload reason: ${d.lastReloadReason === 'power-on' ? 'PowerOn' : d.lastReloadReason}`,
    '',
    `${d.platform} (revision 1.0) with 491520K/32768K bytes of memory.`,
    `${ports} Gigabit Ethernet interfaces`,
    ...(d instanceof Switch ? [`Base ethernet MAC Address       : ${d.bridgeMac}`] : []),
    '255K bytes of non-volatile configuration memory.',
    `${d instanceof Router ? '250880K' : '65536K'} bytes of flash memory.`,
    '',
    `Configuration register is ${register}${next}`,
  ].join('\n');
}

export const RELOAD_COMMANDS: Command[] = [
  { syntax: 'reload', modes: ['privileged'], help: 'Halt and perform a cold restart', run: (s) => {
    const d = requireIos(s);
    return confirmReload(s, d, () => {
      s.reloadRequested = 'Reload Command';
      return '';
    });
  } },
  { syntax: 'reload in <mmm|hhh:mm>', modes: ['privileged'], help: 'Reload after a time interval', run: (s, [t]) => schedule(s, parseDelay(t!), []) },
  { syntax: 'reload in <mmm|hhh:mm> <reason...>', modes: ['privileged'], help: 'Reload after a time interval, with a reason', run: (s, [t, reason]) => schedule(s, parseDelay(t!), reason!.split(/\s+/)) },
  { syntax: 'reload at <hh:mm>', modes: ['privileged'], help: 'Reload at a specific time', run: (s, [t]) => schedule(s, delayUntil(requireIos(s), t!, []).ms, []) },
  { syntax: 'reload at <hh:mm> <day-month-reason...>', modes: ['privileged'], help: 'Reload at a time and date, with a reason', run: (s, [t, rest]) => {
    const { ms, reason } = delayUntil(requireIos(s), t!, rest!.split(/\s+/));
    return schedule(s, ms, reason);
  } },
  { syntax: 'reload cancel', modes: ['privileged'], help: 'Cancel a scheduled reload', run: (s) => {
    const d = requireIos(s);
    if (!d.scheduledReload) return '%No reload is scheduled.';
    d.scheduledReload = undefined;
    return '\n\n***\n*** --- SHUTDOWN ABORTED ---\n***';
  } },
  { syntax: 'show reload', modes: EXEC, help: 'Scheduled reload information', run: (s) => {
    const d = requireIos(s);
    return d.scheduledReload ? describeSchedule(d, d.scheduledReload) : 'No reload is scheduled.';
  } },
  { syntax: 'show version', modes: EXEC, help: 'System hardware and software status', run: (s) => showVersion(requireIos(s)) },
  { syntax: 'config-register <value>', modes: ['config'], help: '0x2102 loads the startup-config, 0x2142 ignores it (password recovery)', run: (s, [v]) => {
    requireIos(s).nextConfigRegister = configRegister(v!);
  } },
  { syntax: 'boot system <file>', modes: ['config'], help: 'flash:<file>: the system image to boot', run: (s, [file]) => {
    const d = requireIos(s);
    const name = file!.replace(/^flash:\/?/i, '');
    if (!/^flash:/i.test(file!)) throw new Error(INVALID);
    if (!d.bootSystem.includes(name)) d.bootSystem.push(name);
  } },
  { syntax: 'boot system flash <file>', modes: ['config'], help: 'The system image to boot from flash', run: (s, [file]) => {
    const d = requireIos(s);
    const name = file!.replace(/^\//, '');
    if (!d.bootSystem.includes(name)) d.bootSystem.push(name);
  } },
  { syntax: 'no boot system', modes: ['config'], help: 'Boot the first image in flash', run: (s) => void (requireIos(s).bootSystem = []) },
];
