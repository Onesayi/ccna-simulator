import { LabRun } from '../labs/run';
import type { LabDefinition } from '../labs/types';
import { isValidIpv6, normaliseIpv6 } from '../core/ipv6';
import { prefixToMask } from '../core/addressing';
import type { Blank, LabPbq, Pbq, PbqMark, PbqScore } from './types';

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Shuffles until the order differs from the original, so an ordering question never starts solved. */
function scramble<T>(items: readonly T[], random: () => number): T[] {
  if (items.length < 2) return [...items];
  for (let tries = 0; tries < 20; tries++) {
    const out = shuffle(items, random);
    if (out.some((x, i) => x !== items[i])) return out;
  }
  return [...items.slice(1), items[0]!];
}

const asList = (a: string | string[]): string[] => (Array.isArray(a) ? a : [a]);

/** "10.1.2.3" with any spacing, or undefined when it is not a valid IPv4 address. */
export function normalizeIp(text: string): string | undefined {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text.replace(/\s+/g, ''));
  if (!m) return undefined;
  const parts = m.slice(1).map(Number);
  return parts.some((p) => p > 255) ? undefined : parts.join('.');
}

/** A mask as a prefix length: "255.255.255.192", "/26" and "26" are all 26. Non-contiguous masks are undefined. */
export function normalizeMask(text: string): number | undefined {
  const t = text.replace(/\s+/g, '');
  const len = /^\/?(\d{1,2})$/.exec(t);
  if (len) {
    const n = Number(len[1]);
    return n <= 32 ? n : undefined;
  }
  const ip = normalizeIp(t);
  if (!ip) return undefined;
  const bits = ip
    .split('.')
    .map((o) => Number(o).toString(2).padStart(8, '0'))
    .join('');
  return /^1*0*$/.test(bits) ? bits.indexOf('0') < 0 ? 32 : bits.indexOf('0') : undefined;
}

const normText = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9.:/]+/g, ' ')
    .trim();

function normNumber(s: string): string | undefined {
  const t = s.replace(/[\s,]/g, '');
  return /^-?\d+$/.test(t) ? String(Number(t)) : undefined;
}

function normNumbers(s: string): string {
  const nums = new Set<number>();
  for (const part of s.split(/[\s,;]+/).filter(Boolean)) {
    const range = /^(\d+)-(\d+)$/.exec(part);
    if (range) for (let n = Number(range[1]); n <= Number(range[2]) && n - Number(range[1]) < 100; n++) nums.add(n);
    else if (/^\d+$/.test(part)) nums.add(Number(part));
    else return `bad:${part}`;
  }
  return [...nums].sort((a, b) => a - b).join(',');
}

/** Whether a typed or picked value matches a blank. Equivalent forms count: masks in either notation, any spacing. */
export function blankOk(blank: Blank, value: string | undefined): boolean {
  const v = (value ?? '').trim();
  if (!v) return false;
  return asList(blank.answer).some((a) => {
    switch (blank.kind) {
      case 'ip':
        return normalizeIp(v) !== undefined && normalizeIp(v) === normalizeIp(a);
      case 'ipv6':
        return isValidIpv6(v) && normaliseIpv6(v) === normaliseIpv6(a);
      case 'mask':
        return normalizeMask(v) !== undefined && normalizeMask(v) === normalizeMask(a);
      case 'number':
        return normNumber(v) !== undefined && normNumber(v) === normNumber(a);
      case 'numbers':
        return normNumbers(v) === normNumbers(a);
      case 'text':
        return normText(v) === normText(a);
      case 'select':
        return v === a;
    }
  });
}

/** The model answer to a blank, in words. Masks show both forms. */
export function blankAnswer(blank: Blank): string {
  const first = asList(blank.answer)[0]!;
  if (blank.kind === 'mask') {
    const p = normalizeMask(first)!;
    return `${prefixToMask(p)} (/${p})`;
  }
  return first;
}

/** The lab definition a lab PBQ runs as, so it gets the same topology builder and grader as the lab catalog. */
export function pbqLab(q: LabPbq): LabDefinition {
  return {
    id: `pbq-${q.id}`,
    title: q.title,
    domain: q.domain,
    blueprint: [q.objective],
    kind: 'challenge',
    difficulty: 2,
    summary: q.title,
    briefing: q.prompt,
    addressing: q.addressing,
    topology: q.topology,
    objectives: q.tasks,
    solution: q.solution,
  };
}

/**
 * One attempt at a PBQ: the shuffled layout and everything the candidate has done so far.
 * It mutates in place; the web app bumps a version after each call to re-render.
 */
export class PbqAttempt {
  /** Match: the token pool in display order. */
  tokens: string[] = [];
  /** Match: slot indices in display order. */
  slotOrder: number[] = [];
  /** Match: the token in each slot, by slot index. */
  placed: (string | undefined)[] = [];
  /** Order: the steps as currently arranged. */
  order: string[] = [];
  /** Categorize: the items in display order. */
  items: string[] = [];
  /** Categorize: the bucket each item was put in. */
  sorted = new Map<string, string>();
  /** Fill: values by row, then column. */
  values: string[][] = [];
  /** Lab: the option picked for each question. */
  picks: (number | undefined)[] = [];
  /** Lab: the live network. */
  run?: LabRun;
  /** Lab: commands typed so far. */
  commands = 0;
  /** Order: the candidate has moved something (an untouched order is not an answer). */
  moved = false;

  constructor(
    readonly q: Pbq,
    private readonly random: () => number = Math.random,
  ) {
    this.reset();
  }

  reset(): void {
    const { q, random } = this;
    this.moved = false;
    this.commands = 0;
    switch (q.type) {
      case 'match':
        this.tokens = shuffle(q.tokens, random);
        this.slotOrder = shuffle(
          q.slots.map((_, i) => i),
          random,
        );
        this.placed = q.slots.map(() => undefined);
        break;
      case 'order':
        this.order = scramble(
          q.steps.map((s) => s.label),
          random,
        );
        break;
      case 'categorize':
        this.items = shuffle(
          q.items.map((i) => i.label),
          random,
        );
        this.sorted = new Map();
        break;
      case 'fill':
        this.values = q.rows.map((r) => r.blanks.map(() => ''));
        break;
      case 'lab':
        this.run = new LabRun(pbqLab(q));
        this.picks = q.questions.map(() => undefined);
        break;
    }
  }

  /** Match: tokens still in the pool. With `reuse`, every token stays available. */
  pool(): string[] {
    if (this.q.type !== 'match') return [];
    if (this.q.reuse) return this.tokens;
    const used = new Set(this.placed.filter(Boolean));
    return this.tokens.filter((t) => !used.has(t));
  }

  /** Match: drops a token into a slot, moving it out of any other slot unless tokens are reusable. */
  place(token: string, slot: number): void {
    if (this.q.type !== 'match' || slot < 0 || slot >= this.placed.length) return;
    if (!this.q.reuse) this.placed = this.placed.map((t) => (t === token ? undefined : t));
    this.placed[slot] = token;
  }

  unplace(slot: number): void {
    if (slot >= 0 && slot < this.placed.length) this.placed[slot] = undefined;
  }

  /** Order: moves the step at `from` to position `to`. */
  move(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= this.order.length || to >= this.order.length) return;
    const [step] = this.order.splice(from, 1);
    this.order.splice(to, 0, step!);
    this.moved = true;
  }

  /** Categorize: puts an item in a bucket, or back in the pool with `undefined`. */
  sort(item: string, bucket: string | undefined): void {
    if (bucket === undefined) this.sorted.delete(item);
    else this.sorted.set(item, bucket);
  }

  fill(row: number, col: number, value: string): void {
    const r = this.values[row];
    if (r && col >= 0 && col < r.length) r[col] = value;
  }

  pick(question: number, option: number | undefined): void {
    if (question >= 0 && question < this.picks.length) this.picks[question] = option;
  }

  /** Lab: counts a command typed into a console. */
  noteCommand(): void {
    this.commands++;
  }

  /** Whether every part has an answer, for the exam's item review. Lab tasks count once any command has been typed. */
  complete(): boolean {
    const { q } = this;
    switch (q.type) {
      case 'match':
        return this.placed.every(Boolean);
      case 'order':
        return this.moved;
      case 'categorize':
        return this.items.every((i) => this.sorted.has(i));
      case 'fill':
        return this.values.every((r) => r.every((v) => v.trim() !== ''));
      case 'lab':
        return this.picks.every((p) => p !== undefined) && (q.tasks.length === 0 || this.commands > 0);
    }
  }

  /** Whether anything has been answered at all. */
  started(): boolean {
    switch (this.q.type) {
      case 'match':
        return this.placed.some(Boolean);
      case 'order':
        return this.moved;
      case 'categorize':
        return this.sorted.size > 0;
      case 'fill':
        return this.values.some((r) => r.some((v) => v.trim() !== ''));
      case 'lab':
        return this.commands > 0 || this.picks.some((p) => p !== undefined);
    }
  }

  /** Scores the attempt: one point per slot, item, blank, position, task and question. Lab tasks run their probes (pings) now. */
  score(): PbqScore {
    const { q } = this;
    const marks: PbqMark[] = [];
    switch (q.type) {
      case 'match':
        q.slots.forEach((s, i) => {
          const given = this.placed[i];
          marks.push({ label: s.label, ok: given !== undefined && asList(s.answer).includes(given), expected: asList(s.answer).join(' or '), given, why: s.why });
        });
        break;
      case 'order':
        q.steps.forEach((s, i) => {
          marks.push({ label: `Step ${i + 1}`, ok: this.order[i] === s.label, expected: s.label, given: this.order[i], why: s.why });
        });
        break;
      case 'categorize':
        q.items.forEach((it) => {
          const given = this.sorted.get(it.label);
          marks.push({ label: it.label, ok: given === it.bucket, expected: it.bucket, given, why: it.why });
        });
        break;
      case 'fill':
        q.rows.forEach((r, ri) =>
          r.blanks.forEach((b, ci) => {
            const given = this.values[ri]?.[ci] ?? '';
            marks.push({ label: `${r.label}: ${q.columns[ci] ?? ''}`.replace(/: $/, ''), ok: blankOk(b, given), expected: blankAnswer(b), given: given || undefined, why: b.why });
          }),
        );
        break;
      case 'lab': {
        // Tasks only count once the candidate has typed something: an untouched network must not earn
        // the "still works" points (staff can still browse, and so on).
        const touched = this.commands > 0;
        const results = touched ? this.run!.grade({ probes: true }) : [];
        q.tasks.forEach((t, i) => {
          const r = results[i];
          marks.push({ label: t.text, ok: r?.status === 'pass', expected: t.text, given: touched ? r?.detail : 'Not attempted', why: t.hint });
        });
        q.questions.forEach((x, i) => {
          const p = this.picks[i];
          marks.push({ label: x.label, ok: p === x.answer, expected: x.options[x.answer]!, given: p === undefined ? undefined : x.options[p], why: x.why });
        });
        break;
      }
    }
    return { earned: marks.filter((m) => m.ok).length, total: marks.length, marks };
  }
}
