import { useEffect, useMemo, useState } from 'react';
import {
  DOMAINS,
  PASS_SCORE,
  PBQ_BANK,
  PBQ_EXAM_SIZES,
  PBQ_MINUTES,
  PBQ_TYPES,
  domainMastery,
  dueList,
  findLab,
  pbqStatus,
  type DomainId,
  type Pbq,
  type PbqScore,
  type PbqStatus,
  type PbqType,
} from '@ccna-sim/engine';
import { Inline, RichText } from '../RichText';
import { questionsFor, usePbq, type PbqSession } from '../../state/pbq';
import { Body } from './bodies';
import './pbq.css';

const DOMAIN_IDS = Object.keys(DOMAINS) as DomainId[];
const pct = (s: PbqScore) => (s.total ? s.earned / s.total : 0);
const fmt = (p: number) => `${Math.round(p * 100)}%`;
const grade = (p: number) => (p >= 0.85 ? 'good' : p >= 0.6 ? 'mid' : 'poor');

function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const STATUS_LABEL: Record<PbqStatus, string> = { new: 'New', weak: 'Weak', due: 'Due', learning: 'Learning', mastered: 'Mastered' };

/** Decorative hero art: a small campus network with a console, drawn for this project. */
function HeroArt() {
  return (
    <svg className="pbq-hero-art" viewBox="0 0 420 260" aria-hidden>
      <defs>
        <linearGradient id="pbq-glow" x1="0" x2="1">
          <stop offset="0" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#a78bfa" />
        </linearGradient>
      </defs>
      <g className="traces">
        <path d="M110 60 H150 V122 H180" />
        <path d="M310 60 H270 V122 H260" />
        <path d="M220 144 V200 H160" />
        <path d="M220 144 V200 H280" />
        <path d="M70 82 V200 H80" className="dim" />
      </g>
      <g className="dev">
        <rect x="30" y="38" width="80" height="44" rx="8" />
        <text x="70" y="65">R1</text>
        <rect x="310" y="38" width="80" height="44" rx="8" />
        <text x="350" y="65">R2</text>
        <rect x="180" y="100" width="80" height="44" rx="8" className="core" />
        <text x="220" y="122">CCNA</text>
        <text x="220" y="136" className="sub">
          200-301
        </text>
        <rect x="80" y="182" width="80" height="36" rx="8" />
        <text x="120" y="205">SW1</text>
        <rect x="280" y="182" width="80" height="36" rx="8" />
        <text x="320" y="205">SW2</text>
      </g>
      <g className="term">
        <rect x="262" y="226" width="150" height="30" rx="5" />
        <text x="270" y="245">R1# show ip route▌</text>
      </g>
      <circle className="pulse" r="4">
        <animateMotion dur="3.2s" repeatCount="indefinite" path="M110 60 H150 V122 H180" />
      </circle>
      <circle className="pulse b" r="4">
        <animateMotion dur="2.6s" repeatCount="indefinite" path="M220 144 V200 H280" />
      </circle>
    </svg>
  );
}

function Pills({ q }: { q: Pbq }) {
  return (
    <span className="pbq-pills">
      <span className="pill">
        {q.domain} {DOMAINS[q.domain]}
      </span>
      <span className="pill">Obj {q.objective}</span>
      <span className={`pill type-${q.type}`}>{PBQ_TYPES[q.type]}</span>
    </span>
  );
}

function ExamSetup({ onCancel }: { onCancel: () => void }) {
  const { settings, startExam } = usePbq();
  const [count, setCount] = useState(settings.count);
  const [minutes, setMinutes] = useState(settings.minutes);
  return (
    <section className="pbq-card pbq-setup" aria-label="Practice exam setup">
      <h3>Practice exam</h3>
      <ul className="rules">
        <li>A plain exam screen: no titles, objectives, hints or feedback until you end the exam.</li>
        <li>Skip and come back, <b>Mark for review</b>, and an <b>Item review</b> screen showing what is unseen, incomplete or complete.</li>
        <li>Every PBQ carries the same weight; each slot, blank, task or question inside it earns partial credit.</li>
        <li>CLI simulations are live networks. Your configuration is graded when the exam ends.</li>
        <li>Scored out of 1000 against a practice pass mark of {PASS_SCORE}.</li>
      </ul>
      <div className="pbq-setup-row">
        <label>
          Questions{' '}
          <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {PBQ_EXAM_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Minutes per question{' '}
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {PBQ_MINUTES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="muted">{count * minutes} minutes in all</span>
      </div>
      <div className="pbq-actions">
        <button className="primary" onClick={() => startExam({ count, minutes })}>
          Begin exam
        </button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

function Home() {
  const { stats, history, startSmart, startDue, startPractice, forget } = usePbq();
  const [setup, setSetup] = useState(false);
  const [filters, setFilters] = useState<{ domain: DomainId | ''; type: PbqType | ''; status: PbqStatus | ''; text: string }>({ domain: '', type: '', status: '', text: '' });
  const now = Date.now();
  const attempted = PBQ_BANK.filter((q) => stats[q.id]).length;
  const mastered = PBQ_BANK.filter((q) => pbqStatus(stats[q.id], now) === 'mastered').length;
  const due = dueList(PBQ_BANK, stats, now).length;
  const tried = Object.values(stats);
  const avg = tried.length ? tried.reduce((n, s) => n + s.last, 0) / tried.length : 0;
  const mastery = domainMastery(PBQ_BANK, stats);
  const labs = PBQ_BANK.filter((q) => q.type === 'lab').length;

  const shown = useMemo(
    () =>
      PBQ_BANK.filter(
        (q) =>
          (!filters.domain || q.domain === filters.domain) &&
          (!filters.type || q.type === filters.type) &&
          (!filters.status || pbqStatus(stats[q.id], now) === filters.status) &&
          (!filters.text || `${q.title} ${q.objective} ${q.prompt}`.toLowerCase().includes(filters.text.toLowerCase())),
      ),
    [filters, stats, now],
  );

  return (
    <div className="pbq-home">
      <section className="pbq-hero">
        <div>
          <span className="eyebrow">CCNA 200-301 v2.0 · PBQ trainer</span>
          <h2>
            Hands-on questions, <span className="grad">scored like exam day</span>
          </h2>
          <p>
            {PBQ_BANK.length} performance-based questions: drag and drop, ordering, subnetting tables, and {labs} live IOS simulations graded by the simulator itself. Every slot, blank and task
            earns partial credit.
          </p>
          <div className="pbq-actions">
            <button className="primary big" onClick={() => setSetup(true)}>
              Start a practice exam
            </button>
            <button className="big" onClick={startSmart}>
              Smart practice
            </button>
          </div>
          <div className="pbq-stats">
            <div>
              <strong>
                {attempted}/{PBQ_BANK.length}
              </strong>
              <span>Attempted</span>
            </div>
            <div>
              <strong>{mastered}</strong>
              <span>Mastered</span>
            </div>
            <div>
              <strong>{tried.length ? fmt(avg) : '–'}</strong>
              <span>Avg score</span>
            </div>
            <div>
              <strong>{due}</strong>
              <span>Due now</span>
            </div>
          </div>
        </div>
        <HeroArt />
      </section>

      {setup && <ExamSetup onCancel={() => setSetup(false)} />}

      <div className="pbq-grid">
        <section className="pbq-card">
          <h3>Study modes</h3>
          <div className="pbq-modes">
            <button className="mode hot" onClick={() => setSetup(true)}>
              <strong>Practice exam</strong>
              <span>Timed, plain exam screen, mark for review, item review, scored out of 1000.</span>
            </button>
            <button className="mode" onClick={startSmart}>
              <strong>Smart practice</strong>
              <span>10 PBQs weighted toward new, weak and due ones, mixed across domains. Instant feedback.</span>
            </button>
            <button className="mode" onClick={startDue} disabled={!due}>
              <strong>Review due ({due})</strong>
              <span>Spaced repetition: misses come back now, perfect scores in 1, 3, 7, 16 and 35 days.</span>
            </button>
            <button className="mode" onClick={() => startPractice(PBQ_BANK.filter((q) => q.type === 'lab').map((q) => q.id), 'CLI simulations')}>
              <strong>CLI simulations ({labs})</strong>
              <span>Configure and troubleshoot live networks from the IOS command line.</span>
            </button>
          </div>
        </section>
        <section className="pbq-card">
          <h3>Mastery by domain</h3>
          <table className="pbq-mastery">
            <tbody>
              {mastery.map((m) => (
                <tr key={m.domain}>
                  <th>
                    {m.domain} {m.name}
                  </th>
                  <td className="bar-cell">
                    <div className={`pbq-bar ${grade(m.pct)}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(m.pct * 100)}>
                      <div style={{ width: fmt(m.pct) }} />
                    </div>
                  </td>
                  <td className="pct">{fmt(m.pct)}</td>
                  <td>
                    <button className="link" onClick={() => startPractice(questionsFor({ domain: m.domain }), `${m.domain} ${m.name}`)}>
                      Practise
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {history.length > 0 && (
            <>
              <h3>Recent exams</h3>
              <div className="pbq-chips">
                {history.map((h) => (
                  <span key={h.at} className={`chip ${h.score >= PASS_SCORE ? 'good' : 'poor'}`}>
                    <b>{h.score}</b> · {h.questions} PBQs · {new Date(h.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                  </span>
                ))}
              </div>
            </>
          )}
          <details className="pbq-tactics">
            <summary>PBQ tactics</summary>
            <ul>
              <li>Read every requirement before touching the CLI, and tick them off as you go.</li>
              <li>
                <Inline text="Verify with show commands: `show ip interface brief`, `show vlan brief`, `show ip route`, `show running-config`." />
              </li>
              <li>Partial credit counts. Do what you are sure of first, then come back.</li>
              <li>Watch the clock: if a simulation stalls, mark it and move on.</li>
            </ul>
          </details>
        </section>
      </div>

      <section className="pbq-card">
        <div className="pbq-bank-head">
          <h3>Question bank</h3>
          <select aria-label="Domain" value={filters.domain} onChange={(e) => setFilters({ ...filters, domain: e.target.value as DomainId | '' })}>
            <option value="">All domains</option>
            {DOMAIN_IDS.map((d) => (
              <option key={d} value={d}>
                {d} {DOMAINS[d]}
              </option>
            ))}
          </select>
          <select aria-label="Type" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value as PbqType | '' })}>
            <option value="">All types</option>
            {(Object.keys(PBQ_TYPES) as PbqType[]).map((t) => (
              <option key={t} value={t}>
                {PBQ_TYPES[t]}
              </option>
            ))}
          </select>
          <select aria-label="Status" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value as PbqStatus | '' })}>
            <option value="">Any status</option>
            {(Object.keys(STATUS_LABEL) as PbqStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <input aria-label="Search" placeholder="Search…" value={filters.text} onChange={(e) => setFilters({ ...filters, text: e.target.value })} />
          <button className="primary" disabled={!shown.length} onClick={() => startPractice(shown.map((q) => q.id), 'Practice')}>
            Practise these ({shown.length})
          </button>
        </div>
        <table className="pbq-bank">
          <thead>
            <tr>
              <th>Question</th>
              <th>Objective</th>
              <th>Type</th>
              <th>Status</th>
              <th>Best</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((q) => {
              const s = stats[q.id];
              const st = pbqStatus(s, now);
              return (
                <tr key={q.id}>
                  <td>
                    <button className="link" onClick={() => startPractice([q.id], q.title)}>
                      {q.title}
                    </button>
                  </td>
                  <td>{q.objective}</td>
                  <td>
                    <span className={`pill type-${q.type}`}>{PBQ_TYPES[q.type]}</span>
                  </td>
                  <td>
                    <span className={`status ${st}`}>{STATUS_LABEL[st]}</span>
                  </td>
                  <td>{s ? fmt(s.best) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {tried.length > 0 && (
          <button className="link small" onClick={() => window.confirm('Forget all PBQ progress saved in this browser?') && forget()}>
            Reset progress
          </button>
        )}
      </section>
    </div>
  );
}

function itemState(s: PbqSession, i: number): 'Unseen' | 'Incomplete' | 'Complete' {
  if (!s.seen.has(i)) return 'Unseen';
  return s.attempts[i]!.complete() ? 'Complete' : 'Incomplete';
}

function ItemReview({ s }: { s: PbqSession }) {
  const { goTo, showReview, finish } = usePbq();
  const states = s.questions.map((_, i) => itemState(s, i));
  const incomplete = states.filter((x) => x !== 'Complete').length;
  const end = () => {
    const warn = [incomplete && `${incomplete} question${incomplete === 1 ? ' is' : 's are'} incomplete`, s.flagged.size && `${s.flagged.size} marked for review`].filter(Boolean).join(' and ');
    if (window.confirm(`${warn ? `${warn}. ` : ''}End the exam? You cannot return to it.`)) finish();
  };
  const first = (pred: (i: number) => boolean) => s.questions.findIndex((_, i) => pred(i));
  return (
    <div className="tc-review">
      <h2>Item review</h2>
      <table>
        <thead>
          <tr>
            <th>Question</th>
            <th>Status</th>
            <th>Marked</th>
          </tr>
        </thead>
        <tbody>
          {s.questions.map((_, i) => (
            <tr key={i}>
              <td>
                <button className="link" onClick={() => goTo(i)}>
                  Question {i + 1}
                </button>
              </td>
              <td className={`st ${states[i]!.toLowerCase()}`}>{states[i]}</td>
              <td>{s.flagged.has(i) ? '⚑ Marked' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tc-foot">
        <button disabled={!s.flagged.size} onClick={() => goTo(first((i) => s.flagged.has(i)))}>
          Review marked
        </button>
        <button disabled={!incomplete} onClick={() => goTo(first((i) => states[i] !== 'Complete'))}>
          Review incomplete
        </button>
        <span className="sp" />
        <button onClick={() => showReview(false)}>Return to question</button>
        <button className="tc-primary" onClick={end}>
          End exam
        </button>
      </div>
    </div>
  );
}

function Runner({ s }: { s: PbqSession }) {
  const { goTo, check, retry, reset, toggleFlag, showReview, finish, leave } = usePbq();
  usePbq((x) => x.version);
  const exam = s.mode === 'exam';
  const [now, setNow] = useState(() => Date.now());
  const left = s.seconds - (now - s.startedAt) / 1000;

  useEffect(() => {
    if (!exam) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [exam]);
  useEffect(() => {
    if (exam && left <= 0) finish();
  }, [exam, left, finish]);
  // A live exam cannot survive a reload (the simulated networks live in memory), so warn first.
  useEffect(() => {
    if (!exam) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [exam]);

  const i = s.current;
  const q = s.questions[i]!;
  const a = s.attempts[i]!;
  const checked = s.checked[i];
  const last = i === s.questions.length - 1;

  if (exam) {
    return (
      <div className="tc">
        <div className="tc-bar">
          <strong>CCNA PBQ practice exam</strong>
          <span className="sp" />
          {!s.review && (
            <label className="tc-mark">
              <input type="checkbox" checked={s.flagged.has(i)} onChange={toggleFlag} /> Mark for review
            </label>
          )}
          <span className="tc-box">
            Question {i + 1} of {s.questions.length}
          </span>
          <span className={`tc-box ${left < 120 ? 'low' : ''}`} role="timer" aria-label="Time remaining">
            Time remaining {clock(left)}
          </span>
        </div>
        {s.review ? (
          <ItemReview s={s} />
        ) : (
          <div className="tc-main">
            <div className="tc-prompt">
              <RichText text={q.prompt} />
              {q.exhibit && <pre className="pbq-exhibit">{q.exhibit}</pre>}
            </div>
            <Body key={i} a={a} exam />
            <div className="tc-foot">
              <button onClick={() => window.confirm('Reset this question? Your answers to it will be cleared.') && reset()}>Reset</button>
              <span className="sp" />
              <button disabled={i === 0} onClick={() => goTo(i - 1)}>
                Previous
              </button>
              <button onClick={() => (last ? showReview(true) : goTo(i + 1))}>Next</button>
              <button className="tc-primary" onClick={() => showReview(true)}>
                Item review
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const p = checked ? pct(checked) : 0;
  return (
    <div className="pbq-run">
      <div className="pbq-run-bar">
        <button className="link" onClick={leave}>
          ← Trainer
        </button>
        <span className="muted">
          {s.label} · {i + 1} / {s.questions.length}
        </span>
        <span className="pbq-dots" aria-label="Questions">
          {s.questions.map((_, j) => {
            const c = s.checked[j];
            return (
              <button key={j} aria-label={`Question ${j + 1}`} aria-current={j === i} className={`dot ${j === i ? 'cur' : ''} ${c ? grade(pct(c)) : ''}`} onClick={() => goTo(j)} />
            );
          })}
        </span>
      </div>
      <div className="pbq-q-head">
        <h2>{q.title}</h2>
        <Pills q={q} />
      </div>
      <div className="pbq-prompt">
        <RichText text={q.prompt} />
        {q.exhibit && <pre className="pbq-exhibit">{q.exhibit}</pre>}
      </div>
      {checked && (
        <div className={`pbq-banner ${grade(p)}`} role="status">
          {p === 1 ? 'Perfect' : p >= 0.6 ? 'Partial credit' : 'Not yet'}: {checked.earned} / {checked.total} correct ({fmt(p)})
          {q.labs?.length ? (
            <span className="pbq-labs">
              {' '}
              · Practise in{' '}
              {q.labs.slice(0, 2).map((id, k) => (
                <span key={id}>
                  {k > 0 && ', '}
                  <a href={`#/labs/${id}`}>{findLab(id)?.title ?? id}</a>
                </span>
              ))}
            </span>
          ) : null}
        </div>
      )}
      <Body key={i} a={a} marks={checked?.marks} exam={false} />
      {checked && (
        <div className="pbq-explain">
          <Inline text={q.explain} />
        </div>
      )}
      <div className="pbq-foot">
        <button disabled={i === 0} onClick={() => goTo(i - 1)}>
          ← Prev
        </button>
        {checked ? (
          <button className="primary" onClick={retry}>
            Try again
          </button>
        ) : (
          <>
            <button className="primary" onClick={check}>
              Check answer
            </button>
            <button onClick={reset}>Reset</button>
          </>
        )}
        <span className="sp" />
        {!last && <button onClick={() => goTo(i + 1)}>Next →</button>}
        <button onClick={finish}>End session</button>
      </div>
    </div>
  );
}

function Results({ s }: { s: PbqSession }) {
  const { leave, startPractice, startExam, settings } = usePbq();
  const [open, setOpen] = useState<number>();
  const r = s.result!;
  const exam = r.exam;
  const took = Math.round((r.finishedAt - s.startedAt) / 1000);
  const overall = r.scores.reduce((n, x) => n + pct(x), 0) / Math.max(1, r.scores.length);
  return (
    <div className="pbq-results">
      {exam ? (
        <div className={`score-card ${exam.passed ? 'pass' : 'fail'}`} role="status">
          <div className="score">
            <strong>{exam.score}</strong> / 1000
          </div>
          <div>
            <div className="verdict">{exam.passed ? 'Pass' : 'Not yet'}</div>
            <div className="muted small">
              {fmt(exam.raw)} of the available points in {clock(Math.min(took, s.seconds))}. Practice pass mark {PASS_SCORE}; Cisco does not publish how simulations are weighted, so treat this as a
              guide.
            </div>
          </div>
          <div className="pbq-actions">
            <button onClick={() => startExam(settings)}>New exam</button>
            <button className="primary" onClick={leave}>
              Back to trainer
            </button>
          </div>
        </div>
      ) : (
        <div className={`score-card ${overall >= 0.85 ? 'pass' : 'fail'}`} role="status">
          <div className="score">
            <strong>{fmt(overall)}</strong>
          </div>
          <div>
            <div className="verdict">{s.label} complete</div>
            <div className="muted small">Questions you did not check were scored as they stood.</div>
          </div>
          <div className="pbq-actions">
            <button className="primary" onClick={leave}>
              Back to trainer
            </button>
          </div>
        </div>
      )}

      {exam && (
        <section>
          <h3>By domain</h3>
          <table className="pbq-mastery">
            <tbody>
              {exam.domains.map((d) => (
                <tr key={d.domain}>
                  <th>
                    {d.domain} {d.name}
                  </th>
                  <td className="bar-cell">
                    <div className={`pbq-bar ${grade(d.pct)}`}>
                      <div style={{ width: fmt(d.pct) }} />
                    </div>
                  </td>
                  <td className="pct">{fmt(d.pct)}</td>
                  <td className="muted small">
                    {d.questions} PBQ{d.questions === 1 ? '' : 's'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {exam.weak.length > 0 && (
            <div className="pbq-weak">
              <h3>Objectives to practise</h3>
              {exam.weak.map((w) => (
                <button key={w.objective} onClick={() => startPractice(questionsFor({ objective: w.objective }), `Objective ${w.objective}`)}>
                  Practise {w.objective}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <section>
        <h3>Question by question</h3>
        <ol className="pbq-review">
          {s.questions.map((q, i) => {
            const sc = r.scores[i]!;
            return (
              <li key={i} className={grade(pct(sc))}>
                <button className="pbq-review-head" aria-expanded={open === i} onClick={() => setOpen(open === i ? undefined : i)}>
                  <span>{q.title}</span>
                  <Pills q={q} />
                  <b>
                    {sc.earned}/{sc.total}
                  </b>
                </button>
                {open === i && (
                  <div className="pbq-review-body">
                    <ul>
                      {sc.marks.map((m, k) => (
                        <li key={k} className={m.ok ? 'ok' : 'bad'}>
                          <span aria-hidden>{m.ok ? '✓' : '✗'}</span> <Inline text={m.label} />
                          {!m.ok && (
                            <div className="small">
                              {m.given !== undefined && q.type !== 'lab' && <span className="muted">You: {m.given} · </span>}
                              <span className="fix">Correct: {m.expected}</span>
                              {m.why && (
                                <div className="why">
                                  <Inline text={m.why} />
                                </div>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p className="pbq-explain">
                      <Inline text={q.explain} />
                    </p>
                    <button onClick={() => startPractice([q.id], q.title)}>Practise this question</button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

/** The PBQ trainer: a home page with progress and study modes, practice with instant feedback, and a timed exam. */
export function PbqView() {
  const session = usePbq((s) => s.session);
  usePbq((s) => s.version);
  return <div className="pbq-page">{!session ? <Home /> : session.result ? <Results s={session} /> : <Runner s={session} />}</div>;
}
