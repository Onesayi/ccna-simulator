/**
 * The IOS configuration archive (`archive` / `path` / `maximum` / `write-memory` / `time-period`),
 * the configuration change logger (`log config`), and the configuration parsing and comparing
 * behind `show archive config differences` and `configure replace`.
 */

/** One line of a configuration and the lines indented under it. */
export interface ConfigNode {
  line: string;
  children: ConfigNode[];
}

/** One command the configuration change logger recorded. */
export interface LoggedCommand {
  index: number;
  session: number;
  user: string;
  /** The command as typed, indented one space per sub-mode level like `show archive log config all`. */
  command: string;
}

export interface RevertTimer {
  /** Virtual time the rollback happens unless `configure confirm` comes first. */
  at: number;
  /** The archive the router goes back to. */
  file: string;
  /** Minutes, for the messages. */
  minutes: number;
  /** `revert timer idle`: the timer restarts on every command. */
  idleMinutes?: number;
  by: string;
  /** The one-minute warning has been logged. */
  warned?: boolean;
}

export const DEFAULT_ARCHIVE_MAXIMUM = 10;
export const MAX_ARCHIVE_MAXIMUM = 14;
export const DEFAULT_LOG_SIZE = 100;

export class ConfigArchive {
  /** `path`: where archives go, as typed (`flash:$h-config`, `tftp://10.0.0.100/$h-`). */
  path?: string;
  /** `maximum`: how many archives a local path keeps (1-14). */
  maximum?: number;
  /** `write-memory`: archive whenever the configuration is saved. */
  writeMemory = false;
  /** `time-period`: archive every so many minutes. */
  timePeriod?: number;
  /** When the next periodic archive is due. */
  nextPeriodicAt?: number;
  /** Archives made since boot: the next one is numbered `count + 1`. */
  count = 0;
  /** Archive files by slot (local paths reuse slots once `maximum` is reached). */
  readonly files: (string | undefined)[] = [];
  /** The slot the newest archive is in. */
  newest?: number;
  /** `log config` / `logging enable`, `logging size`, `notify syslog`, `hidekeys`. */
  readonly log = { configured: false, enabled: false, size: DEFAULT_LOG_SIZE, notifySyslog: false, hidekeys: false };
  readonly logged: LoggedCommand[] = [];
  private logIndex = 0;

  /** `no archive`: the settings go; archives already made stay where they are. */
  reset(): void {
    this.path = this.maximum = this.timePeriod = this.nextPeriodicAt = undefined;
    this.writeMemory = false;
    Object.assign(this.log, { configured: false, enabled: false, size: DEFAULT_LOG_SIZE, notifySyslog: false, hidekeys: false });
  }

  get configured(): boolean {
    return this.path !== undefined || this.maximum !== undefined || this.writeMemory || this.timePeriod !== undefined || this.log.configured;
  }

  /** True when `path` names flash rather than a server. */
  get local(): boolean {
    return /^(flash|disk|nvram|bootflash)\d?:/i.test(this.path ?? '');
  }

  /** The number of archives kept and shown. */
  get limit(): number {
    return this.local ? (this.maximum ?? DEFAULT_ARCHIVE_MAXIMUM) : MAX_ARCHIVE_MAXIMUM;
  }

  /** The archives that still exist, newest first. */
  list(): string[] {
    if (this.newest === undefined) return [];
    const out: string[] = [];
    for (let k = 0; k < this.files.length; k++) {
      const f = this.files[(this.newest - k + this.files.length) % this.files.length];
      if (f) out.push(f);
    }
    return out;
  }

  /** Records a new archive file; returns the file it pushed out of a full rotation, if any. */
  add(file: string): string | undefined {
    const slot = this.count % this.limit;
    this.count++;
    const old = this.files[slot];
    this.files[slot] = file;
    this.newest = slot;
    return old !== file ? old : undefined;
  }

  /** Records a configuration command for `show archive log config`. */
  record(session: number, user: string, command: string): LoggedCommand | undefined {
    if (!this.log.enabled) return undefined;
    const entry = { index: ++this.logIndex, session, user, command: this.log.hidekeys ? hideKeys(command) : command };
    this.logged.push(entry);
    while (this.logged.length > this.log.size) this.logged.shift();
    return entry;
  }

  config(): string[] {
    if (!this.configured) return [];
    const out = ['archive'];
    if (this.log.configured) {
      out.push(' log config');
      if (this.log.enabled) out.push('  logging enable');
      if (this.log.size !== DEFAULT_LOG_SIZE) out.push(`  logging size ${this.log.size}`);
      if (this.log.notifySyslog) out.push('  notify syslog contenttype plaintext');
      if (this.log.hidekeys) out.push('  hidekeys');
    }
    if (this.path !== undefined) out.push(` path ${this.path}`);
    if (this.maximum !== undefined) out.push(` maximum ${this.maximum}`);
    if (this.writeMemory) out.push(' write-memory');
    if (this.timePeriod !== undefined) out.push(` time-period ${this.timePeriod}`);
    return out;
  }
}

/** `hidekeys`: passwords and keys are logged as asterisks. */
export function hideKeys(command: string): string {
  return command.replace(/\b(password|secret|key|community)(\s+(?:\d\s+)?)(\S+)/gi, (_m, word: string, gap: string) => `${word}${gap}*****`);
}

/** Lines that are part of every configuration file but not commands. */
function ignored(line: string): boolean {
  const t = line.trim();
  return t === '' || t.startsWith('!') || t === 'end' || /^version /.test(t) || /^(Building configuration|Current configuration)/.test(t) || t === 'boot-start-marker' || t === 'boot-end-marker';
}

/** Parses configuration text into lines and their sub-mode lines (by indentation). */
export function parseConfig(text: string): ConfigNode[] {
  const root: ConfigNode = { line: '', children: [] };
  const stack: { depth: number; node: ConfigNode }[] = [{ depth: -1, node: root }];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (ignored(line)) continue;
    const depth = line.length - line.trimStart().length;
    while (stack.length > 1 && stack[stack.length - 1]!.depth >= depth) stack.pop();
    const node: ConfigNode = { line: line.trim(), children: [] };
    stack[stack.length - 1]!.node.children.push(node);
    stack.push({ depth, node });
  }
  return groupNumberedAcls(root.children);
}

/**
 * Numbered ACL lines (`access-list 100 permit ...`) are one list: IOS removes the whole list with
 * any `no access-list 100 ...`, so they compare and replace as a unit.
 */
function groupNumberedAcls(nodes: ConfigNode[]): ConfigNode[] {
  const out: ConfigNode[] = [];
  const groups = new Map<string, ConfigNode>();
  for (const n of nodes) {
    const m = /^access-list (\d+) /.exec(n.line);
    if (!m) {
      out.push(n);
      continue;
    }
    let g = groups.get(m[1]!);
    if (!g) {
      g = { line: `access-list ${m[1]}`, children: [] };
      groups.set(m[1]!, g);
      out.push(g);
    }
    g.children.push(n);
  }
  return out;
}

function isAclGroup(n: ConfigNode): boolean {
  return /^access-list \d+$/.test(n.line);
}

/** Lists whose entries are ordered: replaced as a whole when anything in them changed. */
function isOrderedList(n: ConfigNode): boolean {
  return isAclGroup(n) || /^ip access-list /.test(n.line);
}

function same(a: ConfigNode, b: ConfigNode): boolean {
  return a.line === b.line && a.children.length === b.children.length && a.children.every((c, k) => same(c, b.children[k]!));
}

function render(n: ConfigNode, depth: number, sign: string, out: string[]): void {
  if (isAclGroup(n)) {
    for (const c of n.children) out.push(`${' '.repeat(depth)}${sign}${c.line}`);
    return;
  }
  out.push(`${' '.repeat(depth)}${sign}${n.line}`);
  for (const c of n.children) render(c, depth + 1, sign, out);
}

/**
 * `show archive config differences`: contextual diffs from `a` to `b`. Lines only in `b` are
 * marked `+`, lines only in `a` are marked `-`; a changed sub-mode is shown under its parent line.
 */
export function contextualDiff(a: ConfigNode[], b: ConfigNode[], depth = 0): string[] {
  const out: string[] = [];
  const pad = ' '.repeat(depth);
  for (const x of a) {
    const y = b.find((n) => n.line === x.line);
    if (!y) render(x, depth, '-', out);
    else if (!same(x, y)) {
      if (isAclGroup(x)) {
        for (const c of x.children) if (!y.children.some((d) => d.line === c.line)) out.push(`${pad}-${c.line}`);
        for (const c of y.children) if (!x.children.some((d) => d.line === c.line)) out.push(`${pad}+${c.line}`);
        continue;
      }
      out.push(`${pad}${x.line}`);
      const inner = contextualDiff(x.children, y.children, depth + 1);
      // Same lines in a different order: show the whole list again.
      out.push(...(inner.length ? inner : [...x.children.map((c) => `${pad} -${c.line}`), ...y.children.map((c) => `${pad} +${c.line}`)]));
    }
  }
  for (const y of b) if (!a.some((n) => n.line === y.line)) render(y, depth, '+', out);
  return out;
}

/** `show archive config incremental-diffs`: lines of `file` that the running configuration lacks. */
export function incrementalDiff(file: ConfigNode[], running: ConfigNode[], depth = 0): string[] {
  const out: string[] = [];
  for (const f of file) {
    const r = running.find((n) => n.line === f.line);
    if (isAclGroup(f)) {
      for (const c of f.children) if (!r?.children.some((d) => d.line === c.line)) out.push(`${' '.repeat(depth)}${c.line}`);
      continue;
    }
    if (!r) {
      render(f, depth, '', out);
      continue;
    }
    const inner = incrementalDiff(f.children, r.children, depth + 1);
    if (inner.length) out.push(`${' '.repeat(depth)}${f.line}`, ...inner);
  }
  return out;
}

/** One command `configure replace` types, at a sub-mode depth, with the parent lines that lead to it. */
export interface ReplaceStep {
  parents: string[];
  /** The command; a removal is the original line, typed with `no` in front. */
  line: string;
  remove: boolean;
  /** For a removal: the node removed, so its sub-mode lines can be negated one by one if `no <line>` is refused. */
  node?: ConfigNode;
}

/** What `configure replace` must type to turn `running` into `target`: removals first, then additions. */
export function replaceSteps(running: ConfigNode[], target: ConfigNode[], parents: string[] = []): ReplaceStep[] {
  const removals: ReplaceStep[] = [];
  const additions: ReplaceStep[] = [];
  const add = (n: ConfigNode, path: string[]) => {
    if (isAclGroup(n)) {
      for (const c of n.children) additions.push({ parents: path, line: c.line, remove: false });
      return;
    }
    additions.push({ parents: path, line: n.line, remove: false });
    for (const c of n.children) add(c, [...path, n.line]);
  };
  for (const r of running) {
    const t = target.find((n) => n.line === r.line);
    if (!t) {
      removals.push({ parents, line: r.line, remove: true, node: r });
      continue;
    }
    if (same(r, t)) continue;
    if (isOrderedList(r)) {
      // Delete the list and type it again, so its entries keep the target's order.
      removals.push({ parents, line: r.line, remove: true, node: { line: r.line, children: [] } });
      add(t, parents);
      continue;
    }
    const inner = replaceSteps(r.children, t.children, [...parents, r.line]);
    removals.push(...inner.filter((s) => s.remove));
    additions.push(...inner.filter((s) => !s.remove));
  }
  for (const t of target) if (!running.some((n) => n.line === t.line)) add(t, parents);
  return [...removals, ...additions];
}
