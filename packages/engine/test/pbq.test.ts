import { describe, expect, it } from 'vitest';
import {
  BOX_DAYS,
  CliSession,
  DOMAINS,
  PASS_SCORE,
  PBQ_BANK,
  PbqAttempt,
  blankAnswer,
  blankOk,
  buildPbqExam,
  createShell,
  domainMastery,
  dueList,
  evaluate,
  findLab,
  findPbq,
  normalizeIp,
  normalizeMask,
  parsePbqStats,
  pbqStatus,
  pickSmart,
  practiceWeight,
  recordPbq,
  scorePbqExam,
  seededRandom,
  type Blank,
  type Check,
  type DomainId,
  type LabPbq,
  type Pbq,
  type PbqStats,
} from '../src';

const domains = Object.keys(DOMAINS) as DomainId[];
const DAY = 86_400_000;

/** Fills in the model answer for any question type. */
function solve(a: PbqAttempt): void {
  const q = a.q;
  switch (q.type) {
    case 'match':
      q.slots.forEach((s, i) => a.place(Array.isArray(s.answer) ? s.answer[0]! : s.answer, i));
      break;
    case 'order':
      q.steps.forEach((s, i) => a.move(a.order.indexOf(s.label), i));
      break;
    case 'categorize':
      q.items.forEach((it) => a.sort(it.label, it.bucket));
      break;
    case 'fill':
      q.rows.forEach((r, ri) => r.blanks.forEach((b, ci) => a.fill(ri, ci, Array.isArray(b.answer) ? b.answer[0]! : b.answer)));
      break;
    case 'lab':
      a.run!.applySolution();
      a.noteCommand();
      q.questions.forEach((x, i) => a.pick(i, x.answer));
      break;
  }
}

describe('PBQ bank', () => {
  it('has unique ids and covers every domain and question type', () => {
    expect(new Set(PBQ_BANK.map((q) => q.id)).size).toBe(PBQ_BANK.length);
    for (const d of domains) expect(PBQ_BANK.some((q) => q.domain === d)).toBe(true);
    for (const t of ['match', 'order', 'categorize', 'fill', 'lab']) expect(PBQ_BANK.some((q) => q.type === t)).toBe(true);
    expect(findPbq('subnet-table')?.title).toMatch(/Subnet/);
    expect(findPbq('nope')).toBeUndefined();
  });

  for (const q of PBQ_BANK) {
    it(`${q.id} is well formed`, () => {
      expect(domains).toContain(q.domain);
      expect(q.objective.startsWith(q.domain[0]!)).toBe(true);
      expect(q.explain.length).toBeGreaterThan(20);
      for (const lab of q.labs ?? []) expect(findLab(lab), lab).toBeDefined();
      switch (q.type) {
        case 'match': {
          for (const s of q.slots) for (const a of [s.answer].flat()) expect(q.tokens).toContain(a);
          // Distractors: more tokens than distinct answers.
          expect(q.tokens.length).toBeGreaterThan(new Set(q.slots.map((s) => [s.answer].flat()[0])).size);
          if (!q.reuse) expect(new Set(q.slots.map((s) => [s.answer].flat()[0])).size).toBe(q.slots.length);
          break;
        }
        case 'order':
          expect(new Set(q.steps.map((s) => s.label)).size).toBe(q.steps.length);
          break;
        case 'categorize':
          for (const it of q.items) expect(q.buckets).toContain(it.bucket);
          for (const b of q.buckets) expect(q.items.some((it) => it.bucket === b)).toBe(true);
          break;
        case 'fill':
          for (const r of q.rows) {
            expect(r.blanks).toHaveLength(q.columns.length);
            for (const b of r.blanks) {
              for (const ans of [b.answer].flat()) expect(blankOk(b, ans), `${r.label}: ${ans}`).toBe(true);
              if (b.kind === 'select') for (const ans of [b.answer].flat()) expect(b.options).toContain(ans);
            }
          }
          break;
        case 'lab':
          expect(q.tasks.length + q.questions.length).toBeGreaterThan(0);
          for (const x of q.questions) expect(x.answer).toBeLessThan(x.options.length);
          break;
      }
    });

    it(`${q.id} scores 100% with the model answer and less without`, () => {
      const blank = new PbqAttempt(q, seededRandom(7));
      expect(blank.complete()).toBe(false);
      const before = blank.score();
      expect(before.earned).toBeLessThan(before.total);
      const a = new PbqAttempt(q, seededRandom(7));
      solve(a);
      expect(a.complete()).toBe(true);
      expect(a.started()).toBe(true);
      const s = a.score();
      expect(s.marks.filter((m) => !m.ok).map((m) => `${m.label}: ${m.given ?? ''}`)).toEqual([]);
      expect(s.earned).toBe(s.total);
    });
  }
});

/** The facts the lab questions ask about really hold in the simulated network. */
describe('lab question facts', () => {
  const run = (id: string) => {
    const a = new PbqAttempt(findPbq(id)!, seededRandom(1));
    return { a, run: a.run!, q: a.q as LabPbq };
  };
  const check = (r: ReturnType<typeof run>['run'], c: Check) => evaluate(c, (n) => r.device(n)).pass;
  const show = (r: ReturnType<typeof run>['run'], device: string, cmd: string) => {
    const cli = new CliSession(r.device(device), { loggedIn: true });
    cli.execute('enable');
    return cli.execute(cmd);
  };

  it('client-connectivity: PC1 works, PC2 is local only, PC3 and PC4 are cut off', () => {
    const { run: r } = run('client-connectivity');
    expect(check(r, { type: 'ping', from: 'PC1', to: '172.16.1.100', expect: 'success' })).toBe(true);
    expect(check(r, { type: 'ping', from: 'PC2', to: '192.168.10.11', expect: 'success' })).toBe(true);
    expect(check(r, { type: 'ping', from: 'PC2', to: '172.16.1.100', expect: 'fail' })).toBe(true);
    expect(check(r, { type: 'ping', from: 'PC3', to: '172.16.1.100', expect: 'fail' })).toBe(true);
    expect(createShell(r.device('PC4')).execute('ipconfig')).toMatch(/169\.254\./);
  });

  it('dhcp-pool: the first lease is the lowest address that is not excluded', () => {
    const { run: r } = run('dhcp-pool');
    r.applySolution();
    expect(createShell(r.device('PC1')).execute('ipconfig')).toMatch(/192\.168\.40\.31/);
  });

  it('route-lookup: the table holds the routes the questions use', () => {
    const { run: r, q } = run('route-lookup');
    const table = show(r, 'R1', 'show ip route');
    expect(table).toMatch(/S\s+172\.16\.5\.0\/24 \[1\/0\] via 10\.0\.0\.4/);
    expect(table).toMatch(/172\.16\.4\.0\/22 \[1\/0\] via 10\.0\.0\.3/);
    expect(table).toMatch(/192\.168\.100\.0\/24 \[1\/0\] via 10\.0\.0\.8/);
    expect(table).not.toMatch(/via 10\.0\.0\.7/);
    expect(table).toMatch(/Gateway of last resort is 10\.0\.0\.5/);
    expect(q.questions[0]!.options[q.questions[0]!.answer]).toBe('10.0.0.4');
  });

  it('dual-isp-statics: the floating default stays out of the table', () => {
    const { run: r } = run('dual-isp-statics');
    r.applySolution();
    expect(check(r, { type: 'route', device: 'R1', network: '0.0.0.0', prefix: 0, nextHop: '198.51.100.2', absent: true })).toBe(true);
  });

  it('ospf-new-branch: the route cost is 2', () => {
    const { run: r } = run('ospf-new-branch');
    r.applySolution();
    expect(show(r, 'R3', 'show ip route')).toMatch(/O\s+192\.168\.1\.0\/24 \[110\/2\]/);
  });

  it('hsrp-status: R2 is active with the group 10 virtual MAC', () => {
    const { run: r } = run('hsrp-status');
    expect(check(r, { type: 'hsrp', device: 'R2', interface: 'Gi0/0', group: 10, state: 'Active', vip: '192.168.10.1' })).toBe(true);
    expect(check(r, { type: 'hsrp', device: 'R1', interface: 'Gi0/0', group: 10, state: 'Standby' })).toBe(true);
    expect(show(r, 'R2', 'show standby').toLowerCase()).toContain('0000.0c07.ac0a');
  });
});

describe('PBQ attempts', () => {
  const match = findPbq('l2-attacks')!;

  it('moves match tokens between slots unless they are reusable', () => {
    const q = findPbq('dns-records')!;
    const a = new PbqAttempt(q, seededRandom(3));
    a.place('A', 0);
    expect(a.pool()).not.toContain('A');
    a.place('A', 1);
    expect(a.placed[0]).toBeUndefined();
    expect(a.placed[1]).toBe('A');
    a.unplace(1);
    expect(a.pool()).toContain('A');
    a.place('A', 99);
    expect(a.started()).toBe(false);

    const r = new PbqAttempt(match, seededRandom(3));
    r.place('Port security', 0);
    r.place('Port security', 6);
    expect(r.placed.filter((t) => t === 'Port security')).toHaveLength(2);
    expect(r.pool()).toHaveLength(match.type === 'match' ? match.tokens.length : 0);
  });

  it('gives partial credit, one point per slot', () => {
    const a = new PbqAttempt(match, seededRandom(3));
    a.place('Port security', 0);
    a.place('Storm control', 1);
    const s = a.score();
    expect(s.total).toBe(7);
    expect(s.earned).toBe(1);
    expect(s.marks[1]).toMatchObject({ ok: false, expected: 'DHCP snooping', given: 'Storm control' });
  });

  it('starts an ordering question scrambled and scores each position', () => {
    const q = findPbq('syslog-levels')!;
    const a = new PbqAttempt(q, seededRandom(1));
    expect(q.type === 'order' && a.order.join() !== q.steps.map((s) => s.label).join()).toBe(true);
    expect(a.complete()).toBe(false);
    a.move(0, 0);
    a.move(-1, 2);
    expect(a.complete()).toBe(false);
    a.move(0, 1);
    expect(a.complete()).toBe(true);
    const one = new PbqAttempt({ ...q, steps: q.type === 'order' ? q.steps.slice(0, 1) : [] } as Pbq);
    expect(one.order).toHaveLength(1);
  });

  it('sorts and unsorts categorize items', () => {
    const a = new PbqAttempt(findPbq('cdp-vs-lldp')!, seededRandom(2));
    a.sort('Cisco proprietary', 'CDP only');
    expect(a.started()).toBe(true);
    a.sort('Cisco proprietary', undefined);
    expect(a.started()).toBe(false);
  });

  it('fills blanks and ignores ones out of range', () => {
    const a = new PbqAttempt(findPbq('prefix-sizing')!);
    a.fill(0, 0, '255.255.254.0');
    a.fill(0, 1, '510');
    a.fill(9, 0, 'x');
    a.fill(0, 9, 'x');
    const s = a.score();
    expect(s.earned).toBe(2);
    expect(s.marks[0]!.label).toBe('A campus VLAN with 500 hosts: Prefix length');
  });

  it('reset reshuffles and clears a lab run', () => {
    const a = new PbqAttempt(findPbq('dhcp-pool')!, seededRandom(5));
    a.pick(0, 1);
    a.pick(9, 1);
    a.noteCommand();
    expect(a.started()).toBe(true);
    expect(a.complete()).toBe(false);
    const before = a.run;
    a.reset();
    expect(a.run).not.toBe(before);
    expect(a.started()).toBe(false);
    expect(a.picks.every((p) => p === undefined)).toBe(true);
  });

  it('marks a lab task with the grader detail', () => {
    const a = new PbqAttempt(findPbq('ssh-router')!);
    const s = a.score();
    expect(s.total).toBe(7);
    expect(s.marks[0]).toMatchObject({ label: 'R1 has an enable secret', ok: false, given: 'Not attempted' });
    expect(s.marks[6]!.given).toBeUndefined();
  });

  it('gives no free points for an untouched lab', () => {
    const a = new PbqAttempt(findPbq('acl-guest-https')!);
    expect(a.score().earned).toBe(0);
    a.noteCommand();
    // Once work has started, requirements that already hold (staff can still browse) count.
    expect(a.score().earned).toBeGreaterThan(0);
  });
});

describe('PBQ blanks', () => {
  const blank = (kind: Blank['kind'], answer: string | string[], options?: string[]): Blank => ({ kind, answer, options });

  it('accepts equivalent IPv4 and mask forms', () => {
    expect(normalizeIp(' 10.0.0.1 ')).toBe('10.0.0.1');
    expect(normalizeIp('10.0.0.256')).toBeUndefined();
    expect(normalizeIp('10.0.0')).toBeUndefined();
    expect(normalizeMask('/26')).toBe(26);
    expect(normalizeMask('26')).toBe(26);
    expect(normalizeMask('255.255.255.192')).toBe(26);
    expect(normalizeMask('255.255.255.255')).toBe(32);
    expect(normalizeMask('255.0.255.0')).toBeUndefined();
    expect(normalizeMask('/33')).toBeUndefined();
    expect(normalizeMask('nope')).toBeUndefined();
    expect(blankOk(blank('mask', '/26'), '255.255.255.192')).toBe(true);
    expect(blankOk(blank('mask', '/26'), 'x')).toBe(false);
    expect(blankOk(blank('ip', '10.0.0.1'), '10.0.0.01')).toBe(true);
    expect(blankOk(blank('ip', '10.0.0.1'), 'ten')).toBe(false);
    expect(blankAnswer(blank('mask', '/26'))).toBe('255.255.255.192 (/26)');
    expect(blankAnswer(blank('ip', ['1.1.1.1', '2.2.2.2']))).toBe('1.1.1.1');
  });

  it('accepts IPv6 in any valid form', () => {
    const b = blank('ipv6', '2001:db8::1');
    expect(blankOk(b, '2001:0DB8:0000:0000:0000:0000:0000:0001')).toBe(true);
    expect(blankOk(b, '2001:db8::2')).toBe(false);
    expect(blankOk(b, 'zz::1')).toBe(false);
  });

  it('compares numbers, number sets, text and picks', () => {
    expect(blankOk(blank('number', '1022'), '1,022')).toBe(true);
    expect(blankOk(blank('number', '1022'), 'lots')).toBe(false);
    expect(blankOk(blank('numbers', '137,138,139'), '139, 137-138')).toBe(true);
    expect(blankOk(blank('numbers', '20,21'), '20 x')).toBe(false);
    expect(blankOk(blank('text', 'LINEPROTO'), '  lineproto ')).toBe(true);
    expect(blankOk(blank('select', 'b', ['a', 'b']), 'b')).toBe(true);
    expect(blankOk(blank('select', 'b', ['a', 'b']), 'a')).toBe(false);
    expect(blankOk(blank('text', 'x'), '')).toBe(false);
    expect(blankOk(blank('text', 'x'), undefined)).toBe(false);
  });
});

describe('PBQ spaced repetition', () => {
  const now = 1_000 * DAY;

  it('moves questions between Leitner boxes', () => {
    let s: PbqStats = {};
    s = recordPbq(s, 'q', 1, now);
    expect(s.q).toMatchObject({ box: 1, due: now + BOX_DAYS[1] * DAY, attempts: 1, best: 1 });
    s = recordPbq(s, 'q', 1, now);
    expect(s.q!.box).toBe(2);
    s = recordPbq(s, 'q', 0.8, now);
    expect(s.q).toMatchObject({ box: 2, due: now + 3 * DAY, last: 0.8, best: 1 });
    s = recordPbq(s, 'q', 0.5, now);
    expect(s.q).toMatchObject({ box: 1, due: now, attempts: 4 });
    s = recordPbq({}, 'r', 0.75, now);
    expect(s.r!.box).toBe(1);
    for (let i = 0; i < 9; i++) s = recordPbq(s, 'r', 1, now);
    expect(s.r!.box).toBe(BOX_DAYS.length - 1);
  });

  it('labels questions new, weak, due, learning or mastered', () => {
    expect(pbqStatus(undefined, now)).toBe('new');
    const base = { best: 1, attempts: 1, at: now };
    expect(pbqStatus({ ...base, box: 1, due: now, last: 0.4 }, now)).toBe('weak');
    expect(pbqStatus({ ...base, box: 2, due: now - 1, last: 1 }, now)).toBe('due');
    expect(pbqStatus({ ...base, box: 2, due: now + DAY, last: 1 }, now)).toBe('learning');
    expect(pbqStatus({ ...base, box: 3, due: now + DAY, last: 1 }, now)).toBe('mastered');
    expect(pbqStatus({ ...base, box: 5, due: now - 1, last: 1 }, now)).toBe('mastered');
  });

  it('weights practice toward new, weak and overdue questions', () => {
    const base = { last: 1, best: 1, attempts: 1, at: 0 };
    expect(practiceWeight(undefined, now)).toBe(3);
    expect(practiceWeight({ ...base, box: 1, due: now + 1 }, now)).toBe(4);
    expect(practiceWeight({ ...base, box: 1, due: now }, now)).toBe(6);
    expect(practiceWeight({ ...base, box: 2, due: now + 1 }, now)).toBe(2.5);
    expect(practiceWeight({ ...base, box: 3, due: now + 1 }, now)).toBe(1.5);
    expect(practiceWeight({ ...base, box: 5, due: now + 1 }, now)).toBe(1);
  });

  it('picks a mixed smart-practice set and lists due questions', () => {
    const picked = pickSmart(PBQ_BANK, {}, 10, seededRandom(9), now);
    expect(new Set(picked.map((q) => q.id)).size).toBe(10);
    expect(new Set(picked.map((q) => q.domain)).size).toBeGreaterThanOrEqual(4);
    expect(pickSmart(PBQ_BANK.slice(0, 2), {}, 5, seededRandom(1), now)).toHaveLength(2);
    const stats = recordPbq(recordPbq({}, 'vlsm-plan', 0.2, now - 5), 'subnet-table', 0.3, now - 10);
    expect(dueList(PBQ_BANK, stats, now).map((q) => q.id)).toEqual(['subnet-table', 'vlsm-plan']);
  });

  it('reports mastery by domain', () => {
    const m = domainMastery(PBQ_BANK, recordPbq({}, 'subnet-table', 1, now));
    expect(m).toHaveLength(5);
    const infra = m.find((d) => d.domain === '1.0')!;
    expect(infra.attempted).toBe(1);
    expect(infra.pct).toBeCloseTo(1 / infra.total);
    expect(domainMastery([], {})).toEqual([]);
  });

  it('parses stored stats defensively', () => {
    const good = recordPbq({}, 'a', 1, now);
    expect(parsePbqStats(JSON.stringify({ ...good, b: { box: 'x' }, c: null }))).toEqual(good);
    expect(parsePbqStats('[]')).toEqual({});
    expect(parsePbqStats('nope')).toEqual({});
    expect(parsePbqStats(null)).toEqual({});
  });
});

describe('PBQ exam', () => {
  it('draws a spread of questions with a CLI simulation', () => {
    const e = buildPbqExam(PBQ_BANK, { count: 5, minutesPer: 4, seed: 42 });
    expect(e.ids).toHaveLength(5);
    expect(e.seconds).toBe(20 * 60);
    expect(new Set(e.ids).size).toBe(5);
    const qs = e.ids.map((id) => findPbq(id)!);
    expect(qs.some((q) => q.type === 'lab')).toBe(true);
    expect(new Set(qs.map((q) => q.domain)).size).toBeGreaterThanOrEqual(4);
    expect(buildPbqExam(PBQ_BANK, { count: 5, minutesPer: 4, seed: 42 }).ids).toEqual(e.ids);
    expect(buildPbqExam(PBQ_BANK.slice(0, 2), { count: 5, minutesPer: 3 }).ids).toHaveLength(2);
  });

  it('scores every PBQ equally and finds weak objectives', () => {
    const [a, b, c] = ['subnet-table', 'dns-records', 'syslog-levels'].map((id) => findPbq(id)!);
    const r = scorePbqExam([
      { q: a!, score: { earned: 16, total: 16, marks: [] } },
      { q: b!, score: { earned: 3, total: 6, marks: [] } },
      { q: c!, score: { earned: 0, total: 0, marks: [] } },
    ]);
    expect(r.raw).toBeCloseTo(0.5);
    expect(r.score).toBe(500);
    expect(r.passed).toBe(false);
    expect(r.domains.map((d) => d.domain)).toEqual(['1.0', '4.0', '5.0']);
    expect(r.weak.map((w) => w.objective)).toEqual(['5.6', '4.4']);
    const perfect = scorePbqExam([{ q: a!, score: { earned: 1, total: 1, marks: [] } }]);
    expect(perfect.score).toBe(1000);
    expect(perfect.score >= PASS_SCORE && perfect.passed).toBe(true);
    expect(scorePbqExam([]).score).toBe(0);
  });
});
