import { create } from 'zustand';
import {
  PBQ_BANK,
  PbqAttempt,
  buildPbqExam,
  dueList,
  findPbq,
  parsePbqStats,
  pickSmart,
  recordPbq,
  scorePbqExam,
  type DomainId,
  type Pbq,
  type PbqExamResult,
  type PbqScore,
  type PbqStats,
} from '@ccna-sim/engine';

const STATS_KEY = 'ccna-sim:pbq-stats:v1';
const HISTORY_KEY = 'ccna-sim:pbq-exams:v1';
const SETTINGS_KEY = 'ccna-sim:pbq-settings:v1';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows and blocked storage: progress lasts for this visit only.
  }
}

/** One finished test-centre exam, as the home page lists it. */
export interface PbqExamRecord {
  at: number;
  score: number;
  questions: number;
}

function parseHistory(json: string | null): PbqExamRecord[] {
  try {
    const raw: unknown = JSON.parse(json ?? '[]');
    return Array.isArray(raw) ? raw.filter((r): r is PbqExamRecord => typeof r?.at === 'number' && typeof r?.score === 'number' && typeof r?.questions === 'number') : [];
  } catch {
    return [];
  }
}

export interface ExamSettings {
  count: number;
  minutes: number;
}

function parseSettings(json: string | null): ExamSettings {
  try {
    const raw = JSON.parse(json ?? '{}') as Partial<ExamSettings>;
    return { count: typeof raw.count === 'number' ? raw.count : 5, minutes: typeof raw.minutes === 'number' ? raw.minutes : 5 };
  } catch {
    return { count: 5, minutes: 5 };
  }
}

export interface PbqSession {
  mode: 'practice' | 'exam';
  /** What the session is called in the top bar: "Smart practice", "Review due". */
  label: string;
  questions: Pbq[];
  attempts: PbqAttempt[];
  /** Practice: the score from the last Check, per question. Cleared by Try again. */
  checked: (PbqScore | undefined)[];
  current: number;
  /** Exam: marked for review. */
  flagged: Set<number>;
  /** Exam: questions that have been on screen. */
  seen: Set<number>;
  startedAt: number;
  /** Exam: time allowed, in seconds. */
  seconds: number;
  /** Exam: showing the item review screen. */
  review: boolean;
  /** Set when the session has ended. */
  result?: { scores: PbqScore[]; exam?: PbqExamResult; finishedAt: number };
}

interface PbqState {
  stats: PbqStats;
  history: PbqExamRecord[];
  settings: ExamSettings;
  session?: PbqSession;
  /** Bumped after every change to an attempt (they mutate in place), so views re-render. */
  version: number;
  startPractice: (ids: string[], label: string) => void;
  startSmart: () => void;
  startDue: () => void;
  startExam: (settings: ExamSettings) => void;
  /** Runs a change against the current attempt and re-renders. */
  edit: (fn: (a: PbqAttempt) => void) => void;
  goTo: (index: number) => void;
  /** Practice: scores the current question and records it for spaced repetition. */
  check: () => void;
  /** Practice: clears the current question and reshuffles it. */
  retry: () => void;
  /** Resets the current question (exam reset button). */
  reset: () => void;
  toggleFlag: () => void;
  showReview: (on: boolean) => void;
  /** Ends the session: marks every question (exam) and shows the results. */
  finish: () => void;
  leave: () => void;
  forget: () => void;
}

function newSession(mode: PbqSession['mode'], label: string, questions: Pbq[], seconds = 0): PbqSession {
  return {
    mode,
    label,
    questions,
    attempts: questions.map((q) => new PbqAttempt(q)),
    checked: questions.map(() => undefined),
    current: 0,
    flagged: new Set(),
    seen: new Set([0]),
    startedAt: Date.now(),
    seconds,
    review: false,
  };
}

export const usePbq = create<PbqState>((set, get) => {
  const bump = (session?: PbqSession) => set((s) => ({ session: session ?? s.session, version: s.version + 1 }));
  const saveStats = (stats: PbqStats) => {
    write(STATS_KEY, stats);
    set({ stats });
  };

  return {
    stats: parsePbqStats(read(STATS_KEY)),
    history: parseHistory(read(HISTORY_KEY)),
    settings: parseSettings(read(SETTINGS_KEY)),
    version: 0,

    startPractice: (ids, label) => {
      const qs = ids.map(findPbq).filter((q): q is Pbq => !!q);
      if (qs.length) bump(newSession('practice', label, qs));
    },
    startSmart: () => bump(newSession('practice', 'Smart practice', pickSmart(PBQ_BANK, get().stats, 10))),
    startDue: () => {
      const due = dueList(PBQ_BANK, get().stats);
      if (due.length) bump(newSession('practice', 'Review due', due));
    },
    startExam: (settings) => {
      write(SETTINGS_KEY, settings);
      const exam = buildPbqExam(PBQ_BANK, { count: settings.count, minutesPer: settings.minutes });
      set({ settings });
      bump(newSession('exam', 'Practice exam', exam.ids.map((id) => findPbq(id)!), exam.seconds));
    },

    edit: (fn) => {
      const s = get().session;
      if (!s || s.result) return;
      if (s.mode === 'practice' && s.checked[s.current]) return;
      fn(s.attempts[s.current]!);
      bump();
    },
    goTo: (index) => {
      const s = get().session;
      if (!s || index < 0 || index >= s.questions.length) return;
      s.current = index;
      s.seen.add(index);
      s.review = false;
      bump();
    },
    check: () => {
      const s = get().session;
      if (!s || s.mode !== 'practice') return;
      const a = s.attempts[s.current]!;
      const score = a.score();
      s.checked[s.current] = score;
      saveStats(recordPbq(get().stats, a.q.id, score.total ? score.earned / score.total : 0));
      bump();
    },
    retry: () => {
      const s = get().session;
      if (!s) return;
      s.checked[s.current] = undefined;
      s.attempts[s.current]!.reset();
      bump();
    },
    reset: () => {
      const s = get().session;
      if (!s || s.result) return;
      s.attempts[s.current]!.reset();
      bump();
    },
    toggleFlag: () => {
      const s = get().session;
      if (!s) return;
      if (s.flagged.has(s.current)) s.flagged.delete(s.current);
      else s.flagged.add(s.current);
      bump();
    },
    showReview: (on) => {
      const s = get().session;
      if (!s) return;
      s.review = on;
      bump();
    },
    finish: () => {
      const s = get().session;
      if (!s || s.result) return;
      if (s.mode === 'practice') {
        const scores = s.attempts.map((a, i) => s.checked[i] ?? a.score());
        s.result = { scores, finishedAt: Date.now() };
        bump();
        return;
      }
      const scores = s.attempts.map((a) => a.score());
      const exam = scorePbqExam(s.questions.map((q, i) => ({ q, score: scores[i]! })));
      let stats = get().stats;
      s.questions.forEach((q, i) => {
        const sc = scores[i]!;
        stats = recordPbq(stats, q.id, sc.total ? sc.earned / sc.total : 0);
      });
      saveStats(stats);
      const history = [{ at: Date.now(), score: exam.score, questions: s.questions.length }, ...get().history].slice(0, 10);
      write(HISTORY_KEY, history);
      s.result = { scores, exam, finishedAt: Date.now() };
      set({ history });
      bump();
    },
    leave: () => set((s) => ({ session: undefined, version: s.version + 1 })),
    forget: () => {
      write(STATS_KEY, {});
      write(HISTORY_KEY, []);
      set({ stats: {}, history: [] });
    },
  };
});

/** Questions for a domain's or objective's "Practise" button. */
export function questionsFor(filter: { domain?: DomainId; objective?: string }): string[] {
  return PBQ_BANK.filter((q) => (!filter.domain || q.domain === filter.domain) && (!filter.objective || q.objective === filter.objective)).map((q) => q.id);
}
