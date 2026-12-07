import { DOMAINS, type DomainId } from '../labs/types';
import { PASS_SCORE, seededRandom } from '../exam/exam';
import type { Pbq, PbqScore } from './types';

const DAY = 86_400_000;

/** Leitner boxes: days until a question comes back, by box. Box 0 is "never seen". */
export const BOX_DAYS = [0, 1, 3, 7, 16, 35] as const;
export const TOP_BOX = BOX_DAYS.length - 1;

/** A score under this sends the question back to box 1, due again straight away. */
export const WEAK_BELOW = 0.7;

export interface PbqStat {
  box: number;
  /** When it is next due, ms since the epoch. */
  due: number;
  /** The last score, 0 to 1. */
  last: number;
  best: number;
  attempts: number;
  /** When it was last attempted. */
  at: number;
}

export type PbqStats = Record<string, PbqStat>;

/**
 * Records a scored attempt. 100% moves the question up a box; 70% or more keeps its box and date
 * rhythm; under 70% sends it back to box 1, due now.
 */
export function recordPbq(stats: PbqStats, id: string, pct: number, now = Date.now()): PbqStats {
  const prev = stats[id];
  let box = prev?.box ?? 0;
  if (pct >= 1) box = Math.min(TOP_BOX, box + 1);
  else if (pct >= WEAK_BELOW) box = Math.max(1, box);
  else box = 1;
  const due = pct < WEAK_BELOW ? now : now + BOX_DAYS[box]! * DAY;
  return {
    ...stats,
    [id]: { box, due, last: pct, best: Math.max(prev?.best ?? 0, pct), attempts: (prev?.attempts ?? 0) + 1, at: now },
  };
}

export type PbqStatus = 'new' | 'weak' | 'due' | 'learning' | 'mastered';

/** Mastered means box 3 or higher: three perfect attempts with nothing under 70% between them. */
export function pbqStatus(stat: PbqStat | undefined, now = Date.now()): PbqStatus {
  if (!stat) return 'new';
  if (stat.last < WEAK_BELOW) return 'weak';
  if (stat.due <= now && stat.box < TOP_BOX) return 'due';
  return stat.box >= 3 ? 'mastered' : 'learning';
}

/** Questions due for review (weak ones included), most overdue first. */
export function dueList(bank: readonly Pbq[], stats: PbqStats, now = Date.now()): Pbq[] {
  return bank
    .filter((q) => {
      const s = stats[q.id];
      return s && s.due <= now && s.box < TOP_BOX;
    })
    .sort((a, b) => stats[a.id]!.due - stats[b.id]!.due);
}

/** How much smart practice wants a question: new and weak ones most, mastered ones least, overdue ones a bit more. */
export function practiceWeight(stat: PbqStat | undefined, now = Date.now()): number {
  if (!stat) return 3;
  const base = stat.box <= 1 ? 4 : stat.box === 2 ? 2.5 : stat.box === 3 ? 1.5 : 1;
  return stat.due <= now ? base * 1.5 : base;
}

/**
 * Smart practice: `count` questions drawn by weight without replacement. Each pick from a domain
 * halves that domain's weight, so a session mixes topics.
 */
export function pickSmart(bank: readonly Pbq[], stats: PbqStats, count: number, random: () => number = Math.random, now = Date.now()): Pbq[] {
  const left = [...bank];
  const perDomain = new Map<DomainId, number>();
  const out: Pbq[] = [];
  while (out.length < count && left.length) {
    const weights = left.map((q) => practiceWeight(stats[q.id], now) * 0.5 ** (perDomain.get(q.domain) ?? 0));
    let r = random() * weights.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < left.length - 1 && (r -= weights[i]!) >= 0) i++;
    const [q] = left.splice(i, 1);
    out.push(q!);
    perDomain.set(q!.domain, (perDomain.get(q!.domain) ?? 0) + 1);
  }
  return out;
}

export interface DomainMastery {
  domain: DomainId;
  name: string;
  /** Average best score over the domain's questions; unattempted ones count as 0. */
  pct: number;
  attempted: number;
  total: number;
}

export function domainMastery(bank: readonly Pbq[], stats: PbqStats): DomainMastery[] {
  return (Object.keys(DOMAINS) as DomainId[]).flatMap((d) => {
    const qs = bank.filter((q) => q.domain === d);
    if (!qs.length) return [];
    const attempted = qs.filter((q) => stats[q.id]).length;
    const pct = qs.reduce((n, q) => n + (stats[q.id]?.best ?? 0), 0) / qs.length;
    return [{ domain: d, name: DOMAINS[d], pct, attempted, total: qs.length }];
  });
}

/** Parses stored stats defensively: malformed entries are dropped. */
export function parsePbqStats(json: string | null | undefined): PbqStats {
  if (!json) return {};
  try {
    const raw: unknown = JSON.parse(json);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    const out: PbqStats = {};
    for (const [id, s] of Object.entries(raw as Record<string, unknown>)) {
      const v = s as Partial<PbqStat>;
      if (v && ['box', 'due', 'last', 'best', 'attempts', 'at'].every((k) => typeof (v as Record<string, unknown>)[k] === 'number')) out[id] = v as PbqStat;
    }
    return out;
  } catch {
    return {};
  }
}

/* ------------------------------------------------------------------ exam */

export const PBQ_EXAM_SIZES = [3, 4, 5, 6, 8] as const;
export const PBQ_MINUTES = [3, 4, 5, 6, 8] as const;

export interface PbqExam {
  seed: number;
  ids: string[];
  seconds: number;
}

/**
 * Draws an exam: questions spread across domains (round robin over a shuffled domain order),
 * with at least one CLI simulation when the bank has one, in a shuffled order.
 */
export function buildPbqExam(bank: readonly Pbq[], opts: { count: number; minutesPer: number; seed?: number }): PbqExam {
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const random = seededRandom(seed);
  const shuffled = <T>(xs: readonly T[]): T[] => {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  const count = Math.min(opts.count, bank.length);
  const picked: Pbq[] = [];
  const labs = shuffled(bank.filter((q) => q.type === 'lab'));
  if (labs.length && count >= 3) picked.push(labs[0]!);
  const queues = shuffled(Object.keys(DOMAINS) as DomainId[]).map((d) => shuffled(bank.filter((q) => q.domain === d && !picked.includes(q))));
  while (picked.length < count && queues.some((qs) => qs.length)) {
    for (const qs of queues) {
      if (picked.length < count && qs.length) picked.push(qs.shift()!);
    }
  }
  return { seed, ids: shuffled(picked).map((q) => q.id), seconds: count * opts.minutesPer * 60 };
}

export interface PbqExamResult {
  /** Mean of the per-question percentages, 0 to 1. Every PBQ weighs the same. */
  raw: number;
  /** 0 to 1000, like the multiple-choice practice exam. */
  score: number;
  passed: boolean;
  domains: { domain: DomainId; name: string; pct: number; questions: number }[];
  /** Objectives that lost points, most points lost first. */
  weak: { objective: string; domain: DomainId; lost: number }[];
}

export function scorePbqExam(items: readonly { q: Pbq; score: PbqScore }[]): PbqExamResult {
  const pct = (s: PbqScore) => (s.total ? s.earned / s.total : 0);
  const raw = items.length ? items.reduce((n, i) => n + pct(i.score), 0) / items.length : 0;
  const score = Math.round(raw * 1000);
  const domains = (Object.keys(DOMAINS) as DomainId[]).flatMap((d) => {
    const mine = items.filter((i) => i.q.domain === d);
    return mine.length ? [{ domain: d, name: DOMAINS[d], pct: mine.reduce((n, i) => n + pct(i.score), 0) / mine.length, questions: mine.length }] : [];
  });
  const lost = new Map<string, { objective: string; domain: DomainId; lost: number }>();
  for (const { q, score: s } of items) {
    const miss = s.total ? 1 - s.earned / s.total : 1;
    if (miss <= 0) continue;
    const e = lost.get(q.objective) ?? { objective: q.objective, domain: q.domain, lost: 0 };
    e.lost += miss;
    lost.set(q.objective, e);
  }
  const weak = [...lost.values()].sort((a, b) => b.lost - a.lost || a.objective.localeCompare(b.objective));
  return { raw, score, passed: score >= PASS_SCORE, domains, weak };
}
