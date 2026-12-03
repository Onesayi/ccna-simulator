import { IosDevice } from '../devices/ios-device';
import { DEFAULT_LOG_SIZE, MAX_ARCHIVE_MAXIMUM, contextualDiff, incrementalDiff, parseConfig, replaceSteps, type ReplaceStep } from '../services/archive';
import { EXEC, INVALID, abbrev, int, requireIos, type Command, type Session } from './common';
import { configFile, parseLocation, readLocal } from './commands-files';

/**
 * The configuration archive and rollback: `archive` (path, maximum, write-memory, time-period and
 * the `log config` change logger), `archive config`, `show archive`, `show archive config
 * differences`, `configure replace`, and the safety net of `configure terminal revert timer` and
 * `configure confirm`.
 */

/** How many times `configure replace` goes over the differences before it gives up, as IOS. */
const MAX_PASSES = 5;
const MINUTE = 60_000;
const REFUSED = /^% (Invalid|Incomplete|Ambiguous)/;

/** `$t` in an archive path: the time the archive is made, like IOS ("Mar--1-00-12-33"). */
function timestamp(d: IosDevice): string {
  const t = new Date(d.ntp.time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${t.toUTCString().slice(8, 11)}-${String(t.getUTCDate()).padStart(2, '-')}-${pad(t.getUTCHours())}-${pad(t.getUTCMinutes())}-${pad(t.getUTCSeconds())}`;
}

/** The name of the archive numbered `n`: the path with `$h` and `$t` filled in, then `-n`. */
export function archiveName(d: IosDevice, n: number): string {
  const base = (d.archive.path ?? '').replace(/\$h/g, d.hostname).replace(/\$t/g, timestamp(d));
  return `${base}-${n}`;
}

/** The part of a flash URL after `flash:`. */
function flashFile(url: string): string {
  return url.replace(/^[a-z]+\d?:\/?/i, '');
}

/** Writes the running configuration to the next archive file. Returns an error message, or undefined. */
export function createArchive(d: IosDevice): string | undefined {
  const a = d.archive;
  if (a.path === undefined) return '%Archive path is not configured. Configure it with "path" under "archive".';
  const name = archiveName(d, a.count + 1);
  const text = configFile(d);
  if (a.local) {
    d.flash.set(flashFile(name), text);
  } else {
    const loc = parseLocation(name);
    if (loc.kind !== 'remote' || !loc.host || !loc.file) return `%Error opening ${name} (Bad file name)`;
    const r = d.transfer(loc.host, { protocol: loc.protocol, op: 'put', file: loc.file, data: text, username: loc.username ?? d.ftpLogin.username ?? (loc.protocol === 'ftp' ? 'anonymous' : d.hostname), password: loc.password ?? d.ftpLogin.password });
    if (r.status !== 'ok') return `%Error opening ${name} (${r.status === 'timeout' ? 'Timed out' : r.status === 'login-failed' ? 'Incorrect Login/Password' : 'Connection refused by remote host'})`;
  }
  const old = a.add(name);
  // A full rotation on flash overwrites the oldest archive.
  if (old && a.local && flashFile(old) !== flashFile(name)) d.flash.delete(flashFile(old));
  return undefined;
}

/** Reads a configuration file named the way IOS commands take it. */
function readConfig(d: IosDevice, word: string): { text: string } | { error: string } {
  const loc = parseLocation(word);
  if (loc.kind === 'remote') {
    if (!loc.host || !loc.file) return { error: `%Error opening ${word} (Bad file name)` };
    const r = d.transfer(loc.host, { protocol: loc.protocol, op: 'get', file: loc.file, username: loc.username ?? d.ftpLogin.username ?? (loc.protocol === 'ftp' ? 'anonymous' : d.hostname), password: loc.password ?? d.ftpLogin.password });
    if (r.status !== 'ok') return { error: `%Error opening ${word} (${r.status === 'not-found' ? 'No such file or directory' : 'Timed out'})` };
    return { text: r.data ?? '' };
  }
  const local = readLocal(d, loc);
  return typeof local === 'string' ? { error: local } : { text: local.data };
}

// ---------------------------------------------------------------- configure replace

interface ReplaceResult {
  passes: number;
  /** `list`: the commands each pass typed. */
  listing: string[];
  /** Lines still different after the last pass. */
  failed: string[];
}

/** The line a removal types: `no <line>`, or the line without `no` for a default turned off. */
function negations(line: string): string[] {
  if (line.startsWith('no ')) return [line.slice(3)];
  const words = line.split(' ');
  // `no ip address 10.0.0.1 255.255.255.0` is refused, `no ip address` is not: try shorter forms.
  return Array.from({ length: words.length }, (_, k) => `no ${words.slice(0, words.length - k).join(' ')}`);
}

/**
 * Makes the running configuration match `target` the way `configure replace` does: compare, type
 * the removals (`no ...`) and additions, and compare again, up to five passes.
 */
export function replaceConfig(d: IosDevice, target: string): ReplaceResult {
  const want = parseConfig(target);
  const listing: string[] = [];
  let passes = 0;
  const shell = IosDevice.openShell!(d);
  for (; passes < MAX_PASSES; passes++) {
    const steps = replaceSteps(parseConfig(configFile(d)), want);
    if (!steps.length) break;
    listing.push(`!Pass ${passes + 1}`, '!List of Commands:');
    shell.execute('end');
    shell.execute('configure terminal');
    let context: string[] = [];
    const type = (parents: string[], line: string): string => {
      // Get to the right sub-mode: back to global configuration, then down through the parents.
      if (parents.join('\n') !== context.join('\n')) {
        shell.execute('end');
        shell.execute('configure terminal');
        parents.forEach((p, k) => {
          shell.execute(p);
          if (context[k] !== p) listing.push(`${' '.repeat(k)}${p}`);
        });
        context = parents;
      }
      return shell.execute(line);
    };
    const remove = (step: ReplaceStep): void => {
      const depth = step.parents.length;
      for (const attempt of negations(step.line)) {
        if (!REFUSED.test(type(step.parents, attempt))) {
          listing.push(`${' '.repeat(depth)}${attempt}`);
          return;
        }
      }
      // `no interface GigabitEthernet0/1` is refused: clear the lines inside it instead.
      for (const child of step.node?.children ?? []) remove({ parents: [...step.parents, step.line], line: child.line, remove: true, node: child });
    };
    for (const step of steps) {
      if (step.remove) remove(step);
      else {
        type(step.parents, step.line);
        listing.push(`${' '.repeat(step.parents.length)}${step.line}`);
        // A line that opens a sub-mode is now the context for the lines under it.
        context = [...step.parents, step.line];
      }
    }
    listing.push('end');
    shell.execute('end');
    d.network?.converge();
  }
  const left = replaceSteps(parseConfig(configFile(d)), want);
  return { passes, listing, failed: left.map((s) => `${' '.repeat(s.parents.length)}${s.remove ? `no ${s.line}` : s.line}`) };
}

function replaceReport(r: ReplaceResult, list: boolean): string {
  const lines = list ? [...r.listing] : [];
  lines.push(`Total number of passes: ${Math.max(1, r.passes)}`);
  if (r.failed.length) lines.push('Rollback aborted after 5 passes', '%The following commands could not be applied:', ...r.failed);
  else lines.push('Rollback Done');
  return lines.join('\n');
}

// ---------------------------------------------------------------- revert timer

function who(s: Session): string {
  return `${s.remote ? s.user.split('@')[0] : 'console'}(Priv: 15, View: parser)`;
}

/** Backs up the running configuration and starts a rollback timer. Returns an error, or undefined. */
function startRevert(s: Session, d: IosDevice, minutes: number, idle: boolean): string | undefined {
  if (d.revert) return '%Rollback Confirmed Change: a rollback is already pending. Use "configure confirm" or "configure revert".';
  if (d.archive.path === undefined) return '%Archive path is not configured. Configure "archive" with a "path" to use the revert timer.';
  const error = createArchive(d);
  if (error) return error;
  const file = d.archive.list()[0]!;
  d.revert = { at: d.network!.scheduler.now + minutes * MINUTE, file, minutes, idleMinutes: idle ? minutes : undefined, by: who(s) };
  d.log.push(
    `%ARCHIVE_DIFF-5-ROLLBK_CNFMD_CHG_BACKUP: Backing up current running config to ${file}`,
    `%ARCHIVE_DIFF-5-ROLLBK_CNFMD_CHG_START_${idle ? 'IDLETIMER' : 'ABSTIMER'}: User: ${who(s)}: Scheduled to rollback to config ${file} ${idle ? `if router is not accessed for ${minutes} minutes` : `in ${minutes} minutes`}`,
  );
  return undefined;
}

/** The timer ran out (or `configure revert now`): back to the archived configuration. */
function rollBack(d: IosDevice): void {
  const pending = d.revert;
  if (!pending) return;
  d.revert = undefined;
  d.log.push(`%ARCHIVE_DIFF-5-ROLLBK_CNFMD_CHG_ROLLBACK_START: Start rolling to: ${pending.file}`);
  const file = readConfig(d, pending.file);
  if ('error' in file) {
    d.log.push(`%ARCHIVE_DIFF-3-ROLLBK_CNFMD_CHG_ROLLBACK_FAIL: Rollback to ${pending.file} failed: ${file.error}`);
    return;
  }
  const r = replaceConfig(d, file.text);
  d.log.push(r.failed.length ? `%ARCHIVE_DIFF-3-ROLLBK_CNFMD_CHG_ROLLBACK_FAIL: Rollback to ${pending.file} left ${r.failed.length} lines different` : `%ARCHIVE_DIFF-5-ROLLBK_CNFMD_CHG_ROLLBACK_DONE: Rollback to ${pending.file} complete`);
  d.configDirty = true;
}

IosDevice.onTimers = (d) => {
  let fired = false;
  const now = d.network?.scheduler.now ?? 0;
  const a = d.archive;
  if (a.timePeriod !== undefined && a.path !== undefined) {
    a.nextPeriodicAt ??= now + a.timePeriod * MINUTE;
    while (now >= a.nextPeriodicAt) {
      const error = createArchive(d);
      if (error) d.log.push(error);
      a.nextPeriodicAt += a.timePeriod * MINUTE;
      fired = true;
    }
  }
  const r = d.revert;
  if (r && !r.warned && now >= r.at - MINUTE && now < r.at) {
    r.warned = true;
    d.log.push(`%ARCHIVE_DIFF-5-ROLLBK_CNFMD_CHG_WARNING_ABSTIMER: System will rollback to config ${r.file} in one minute. Enter "configure confirm" if you wish to keep what you've configured`);
  }
  if (r && now >= r.at) {
    rollBack(d);
    fired = true;
  }
  return fired;
};

IosDevice.onConfigCommand = (d, session, command, depth) => {
  const entry = d.archive.record(session.sessionId, session.user, `${' '.repeat(depth)}${command}`);
  if (entry && d.archive.log.notifySyslog) d.log.push(`%PARSER-5-CFGLOG_LOGGEDCMD: User:${session.user.split('@')[0]}  logged command:${entry.command.trim()}`);
  if (d.revert?.idleMinutes) d.revert.at = (d.network?.scheduler.now ?? 0) + d.revert.idleMinutes * MINUTE;
};

IosDevice.onSave = (d) => {
  if (!d.archive.writeMemory || d.archive.path === undefined) return;
  const error = createArchive(d);
  if (error) d.log.push(error);
};

// ---------------------------------------------------------------- show

function showArchive(d: IosDevice): string {
  const a = d.archive;
  if (a.path === undefined) return 'Archive feature not enabled';
  const lines = [`The maximum archive configurations allowed is ${a.limit}.`, `The next archive file will be named ${archiveName(d, a.count + 1)}`, ' Archive #  Name'];
  for (let k = 0; k < a.limit; k++) {
    const f = a.files[k];
    lines.push(`   ${String(k + 1).padEnd(9)}${f ?? ''}${f && k === a.newest ? ' <- Most Recent' : ''}`.trimEnd());
  }
  return lines.join('\n');
}

function showLog(d: IosDevice): string {
  const a = d.archive;
  if (!a.log.enabled && !a.logged.length) return '% Configuration logging is not enabled: "archive", "log config", "logging enable".';
  return [' idx   sess           user@line      Logged command', ...a.logged.map((e) => `${String(e.index).padStart(5)} ${String(e.session).padStart(5)} ${e.user.padStart(22)}  |${e.command}`)].join('\n');
}

function differences(d: IosDevice, a: string | undefined, b: string | undefined): string {
  const first = readConfig(d, a ?? 'nvram:startup-config');
  if ('error' in first) return first.error;
  const second = b ? readConfig(d, b) : { text: configFile(d) };
  if ('error' in second) return second.error;
  const diff = contextualDiff(parseConfig(first.text), parseConfig(second.text));
  return diff.length ? ['!Contextual Config Diffs:', ...diff].join('\n') : '!No changes were found';
}

// ---------------------------------------------------------------- commands

function archiveOf(s: Session) {
  return requireIos(s).archive;
}

/** `configure replace <url> [list] [force] [time <minutes>] [nolock]`. */
function configureReplace(s: Session, url: string, options: string[]): string {
  const d = requireIos(s);
  let list = false;
  let force = false;
  let minutes: number | undefined;
  for (let k = 0; k < options.length; k++) {
    const o = options[k]!;
    if (abbrev(o, 'list')) list = true;
    else if (abbrev(o, 'force')) force = true;
    else if (abbrev(o, 'time')) minutes = int(options[++k], 1, 120);
    else if (abbrev(o, 'nolock') || abbrev(o, 'ignorecase')) continue;
    else throw new Error(INVALID);
  }
  const file = readConfig(d, url);
  if ('error' in file) return file.error;
  if (minutes !== undefined && d.archive.path === undefined) return '%Archive path is not configured. Configure "archive" with a "path" to use the time option.';
  const go = (): string => {
    if (minutes !== undefined) {
      const error = startRevert(s, d, minutes, false);
      if (error) return error;
    }
    const r = replaceConfig(d, file.text);
    d.configDirty = true;
    d.log.push(`%SYS-5-CONFIG_I: Configured from ${url} by ${s.remote ? 'vty0' : 'console'}`);
    return replaceReport(r, list);
  };
  if (force) return go();
  s.io.ask(
    'This will apply all necessary additions and deletions\nto replace the current running configuration with the\ncontents of the specified configuration file, which is\nassumed to be a complete configuration, not a partial\nconfiguration. Enter Y if you are sure you want to proceed. ? [no]: ',
    (answer) => (/^y(es)?$/i.test(answer) ? go() : ''),
  );
  return '';
}

export const ARCHIVE_COMMANDS: Command[] = [
  { syntax: 'archive', modes: ['config'], help: 'Archive the configuration (path, maximum, write-memory, time-period, log config)', run: (s) => {
    requireIos(s);
    s.mode = 'config-archive';
  } },
  { syntax: 'no archive', modes: ['config'], help: 'Remove the archive settings (archives already made stay)', run: (s) => archiveOf(s).reset() },
  { syntax: 'path <url>', modes: ['config-archive'], help: 'flash:$h-config | tftp://<ip>/$h-config ($h hostname, $t time)', run: (s, [url]) => {
    if (!/^(flash\d?|tftp|ftp|scp|sftp):/i.test(url!)) throw new Error(INVALID);
    const a = archiveOf(s);
    a.path = url;
    if (!a.local) a.maximum = undefined;
  } },
  { syntax: 'no path', modes: ['config-archive'], help: 'Stop archiving', run: (s) => {
    const a = archiveOf(s);
    a.path = a.maximum = undefined;
  } },
  { syntax: 'maximum <count>', modes: ['config-archive'], help: 'Archives kept on flash (1-14); the oldest is overwritten', run: (s, [n]) => {
    const a = archiveOf(s);
    if (a.path === undefined) throw new Error('Please configure the archive path first');
    if (!a.local) throw new Error('The maximum only applies to an archive path on flash');
    a.maximum = int(n, 1, MAX_ARCHIVE_MAXIMUM);
  } },
  { syntax: 'no maximum', modes: ['config-archive'], help: 'Keep the default of 10', run: (s) => void (archiveOf(s).maximum = undefined) },
  { syntax: 'write-memory', modes: ['config-archive'], help: 'Archive every time the configuration is saved', run: (s) => void (archiveOf(s).writeMemory = true) },
  { syntax: 'no write-memory', modes: ['config-archive'], help: 'Do not archive on save', run: (s) => void (archiveOf(s).writeMemory = false) },
  { syntax: 'time-period <minutes>', modes: ['config-archive'], help: 'Archive every so many minutes (1-525600)', run: (s, [n]) => {
    const a = archiveOf(s);
    a.timePeriod = int(n, 1, 525600);
    a.nextPeriodicAt = (s.device.network?.scheduler.now ?? 0) + a.timePeriod * MINUTE;
  } },
  { syntax: 'no time-period', modes: ['config-archive'], help: 'Stop periodic archives', run: (s) => {
    const a = archiveOf(s);
    a.timePeriod = a.nextPeriodicAt = undefined;
  } },
  { syntax: 'log config', modes: ['config-archive'], help: 'Configuration change logger', run: (s) => {
    archiveOf(s).log.configured = true;
    s.mode = 'config-archive-log-cfg';
  } },
  { syntax: 'no log config', modes: ['config-archive'], help: 'Turn the configuration change logger off', run: (s) => {
    const log = archiveOf(s).log;
    Object.assign(log, { configured: false, enabled: false, size: DEFAULT_LOG_SIZE, notifySyslog: false, hidekeys: false });
  } },
  { syntax: 'logging enable', modes: ['config-archive-log-cfg'], help: 'Record every configuration command', run: (s) => void (archiveOf(s).log.enabled = true) },
  { syntax: 'no logging enable', modes: ['config-archive-log-cfg'], help: 'Stop recording', run: (s) => void (archiveOf(s).log.enabled = false) },
  { syntax: 'logging size <entries>', modes: ['config-archive-log-cfg'], help: 'Commands kept (1-1000, default 100)', run: (s, [n]) => void (archiveOf(s).log.size = int(n, 1, 1000)) },
  { syntax: 'notify syslog', modes: ['config-archive-log-cfg'], help: 'Also send each command to syslog', run: (s) => void (archiveOf(s).log.notifySyslog = true) },
  { syntax: 'notify syslog contenttype plaintext', modes: ['config-archive-log-cfg'], help: 'Also send each command to syslog', run: (s) => void (archiveOf(s).log.notifySyslog = true) },
  { syntax: 'no notify syslog', modes: ['config-archive-log-cfg'], help: 'Do not send commands to syslog', run: (s) => void (archiveOf(s).log.notifySyslog = false) },
  { syntax: 'hidekeys', modes: ['config-archive-log-cfg'], help: 'Log passwords and keys as *****', run: (s) => void (archiveOf(s).log.hidekeys = true) },
  { syntax: 'no hidekeys', modes: ['config-archive-log-cfg'], help: 'Log passwords as typed', run: (s) => void (archiveOf(s).log.hidekeys = false) },

  { syntax: 'archive config', modes: ['privileged'], help: 'Archive the running configuration now', run: (s) => createArchive(requireIos(s)) },
  { syntax: 'show archive', modes: EXEC, help: 'Archived configurations', run: (s) => showArchive(requireIos(s)) },
  { syntax: 'show archive config differences', modes: ['privileged'], help: 'startup-config compared with running-config', run: (s) => differences(requireIos(s), undefined, undefined) },
  { syntax: 'show archive config differences <file>', modes: ['privileged'], help: 'A file compared with running-config', run: (s, [f]) => differences(requireIos(s), f, undefined) },
  { syntax: 'show archive config differences <file> <file2>', modes: ['privileged'], help: 'Two files compared', run: (s, [a, b]) => differences(requireIos(s), a, b) },
  { syntax: 'show archive config incremental-diffs <file>', modes: ['privileged'], help: 'Lines in the file that running-config lacks', run: (s, [f]) => {
    const d = requireIos(s);
    const file = readConfig(d, f!);
    if ('error' in file) return file.error;
    const lines = incrementalDiff(parseConfig(file.text), parseConfig(configFile(d)));
    return lines.length ? ['!List of Commands:', ...lines, 'end'].join('\n') : '!No changes were found';
  } },
  { syntax: 'show archive log config all', modes: ['privileged'], help: 'Configuration commands typed, by session and user', run: (s) => showLog(requireIos(s)) },
  { syntax: 'configure replace <url>', modes: ['privileged'], help: 'Replace the running-config with a file (asks to confirm)', run: (s, [url]) => configureReplace(s, url!, []) },
  { syntax: 'configure replace <url> <options...>', modes: ['privileged'], help: '[list] [force] [time <minutes>]: list the commands, skip the question, or roll back unless confirmed', run: (s, [url, opts]) => configureReplace(s, url!, opts!.split(/\s+/)) },
  { syntax: 'configure terminal revert timer <minutes>', modes: ['privileged'], help: 'Configure with a safety net: roll back unless "configure confirm" within the time', run: (s, [m]) => {
    const error = startRevert(s, requireIos(s), int(m, 1, 120), false);
    if (error) return error;
    s.mode = 'config';
    return 'Enter configuration commands, one per line.  End with CNTL/Z.';
  } },
  { syntax: 'configure terminal revert timer idle <minutes>', modes: ['privileged'], help: 'Roll back if nothing is typed for the time', run: (s, [m]) => {
    const error = startRevert(s, requireIos(s), int(m, 1, 120), true);
    if (error) return error;
    s.mode = 'config';
    return 'Enter configuration commands, one per line.  End with CNTL/Z.';
  } },
  { syntax: 'configure confirm', modes: ['privileged'], help: 'Keep the changes: cancel the pending rollback', run: (s) => {
    const d = requireIos(s);
    if (!d.revert) return '% No Rollback Confirmed Change pending';
    d.revert = undefined;
    d.log.push(`%ARCHIVE_DIFF-5-ROLLBK_CNFMD_CHG_CONFIRM: User: ${who(s)}: Confirm the configuration change`);
  } },
  { syntax: 'configure revert now', modes: ['privileged'], help: 'Roll back to the archived configuration at once', run: (s) => {
    const d = requireIos(s);
    if (!d.revert) return '% No Rollback Confirmed Change pending';
    rollBack(d);
  } },
  { syntax: 'configure revert timer <minutes>', modes: ['privileged'], help: 'Restart the rollback timer', run: (s, [m]) => {
    const d = requireIos(s);
    if (!d.revert) return '% No Rollback Confirmed Change pending';
    const minutes = int(m, 1, 120);
    Object.assign(d.revert, { at: (d.network?.scheduler.now ?? 0) + minutes * MINUTE, minutes, warned: false });
    d.log.push(`%ARCHIVE_DIFF-5-ROLLBK_CNFMD_CHG_RESET_ABSTIMER: User: ${who(s)}: Reset Rollback Confirmed Change timer(absolute) to ${minutes} minutes`);
  } },
];
