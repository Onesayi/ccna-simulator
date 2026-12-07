import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { createShell, type Device, type LabPbq, type PbqAttempt, type PbqMark, type Shell } from '@ccna-sim/engine';
import { DeviceIcon, type IconKind } from '../DeviceIcon';
import { DeviceTerminal } from '../DeviceTerminal';
import { Inline } from '../RichText';
import { usePbq } from '../../state/pbq';

/** What every question body gets: the attempt, whether it is read-only, and the marks once checked. */
export interface BodyProps {
  a: PbqAttempt;
  marks?: PbqMark[];
  /** Exam mode: no hints. */
  exam: boolean;
}

const edit = (fn: (a: PbqAttempt) => void) => usePbq.getState().edit(fn);

/** A drag payload: the token, and the slot or bucket it came from (empty for the pool). */
interface Drag {
  token: string;
  from: string;
}
const DRAG_TYPE = 'application/x-pbq';
function setDrag(e: DragEvent, d: Drag) {
  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(d));
  e.dataTransfer.setData('text/plain', d.token);
  e.dataTransfer.effectAllowed = 'move';
}
function getDrag(e: DragEvent): Drag | undefined {
  try {
    return JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as Drag;
  } catch {
    return undefined;
  }
}

function Feedback({ mark, exam }: { mark?: PbqMark; exam: boolean }) {
  if (!mark || exam) return null;
  return (
    <div className="pbq-feedback">
      {!mark.ok && <div className="fix">✓ Correct: {mark.expected}</div>}
      {mark.why && <div className="why"><Inline text={mark.why} /></div>}
    </div>
  );
}

const markClass = (m?: PbqMark) => (m ? (m.ok ? 'ok' : 'bad') : '');

/** A token that can be dragged, or clicked to pick up and then clicked into place. */
function Token({ token, from, selected, onSelect, locked }: { token: string; from: string; selected: boolean; onSelect: () => void; locked: boolean }) {
  return (
    <button
      type="button"
      className={`pbq-token ${selected ? 'sel' : ''}`}
      draggable={!locked}
      disabled={locked}
      aria-pressed={selected}
      onDragStart={(e) => setDrag(e, { token, from })}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {token}
    </button>
  );
}

/** Drop target shared by slots, buckets and the pool. */
function useDrop(onDrop: (d: Drag) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        const d = getDrag(e);
        if (d) onDrop(d);
      },
    },
  };
}

function Pool({ label, children, onDrop, hasSel }: { label: string; children: ReactNode; onDrop: (d: Drag) => void; hasSel: boolean }) {
  const { over, handlers } = useDrop(onDrop);
  return (
    <aside className={`pbq-pool ${over ? 'over' : ''} ${hasSel ? 'armed' : ''}`} aria-label={label} {...handlers}>
      <h4>{label}</h4>
      <div className="pbq-tokens">{children}</div>
    </aside>
  );
}

function DropZone({ label, children, onDrop, onClick, className, armed }: { label: string; children: ReactNode; onDrop: (d: Drag) => void; onClick: () => void; className: string; armed: boolean }) {
  const { over, handlers } = useDrop(onDrop);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      className={`pbq-drop ${className} ${over ? 'over' : ''} ${armed ? 'armed' : ''}`}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      {...handlers}
    >
      {children}
    </div>
  );
}

export function MatchBody({ a, marks, exam }: BodyProps) {
  const q = a.q;
  const [sel, setSel] = useState<Drag>();
  if (q.type !== 'match') return null;
  const locked = !!marks;
  const put = (d: Drag, slot: number) => {
    edit((x) => {
      if (d.from && !q.reuse) x.unplace(Number(d.from));
      x.place(d.token, slot);
    });
    setSel(undefined);
  };
  const back = (d: Drag) => {
    if (d.from) edit((x) => x.unplace(Number(d.from)));
    setSel(undefined);
  };
  return (
    <div className="pbq-two" onClick={() => setSel(undefined)}>
      <div className="pbq-slots">
        {a.slotOrder.map((i) => {
          const slot = q.slots[i]!;
          const token = a.placed[i];
          const m = marks?.[i];
          return (
            <div key={i} className={`pbq-slot ${markClass(m)}`}>
              <div className="pbq-slot-label">
                <Inline text={slot.label} />
              </div>
              <DropZone
                label={`Answer for: ${slot.label}`}
                className={token ? 'filled' : ''}
                armed={!!sel && !locked}
                onDrop={(d) => !locked && put(d, i)}
                onClick={() => {
                  if (locked) return;
                  if (sel) put(sel, i);
                  else if (token) edit((x) => x.unplace(i));
                }}
              >
                {token ? (
                  <span onClick={(e) => e.stopPropagation()}>
                    <Token token={token} from={String(i)} locked={locked} selected={sel?.from === String(i)} onSelect={() => setSel(sel?.from === String(i) ? undefined : { token, from: String(i) })} />
                  </span>
                ) : (
                  <span className="pbq-placeholder">{q.poolLabel}</span>
                )}
              </DropZone>
              <Feedback mark={m} exam={exam} />
            </div>
          );
        })}
      </div>
      <Pool label={q.poolLabel} onDrop={back} hasSel={!!sel?.from}>
        {a.pool().map((t) => (
          <Token key={t} token={t} from="" locked={locked} selected={sel?.token === t && !sel.from} onSelect={() => setSel(sel?.token === t && !sel.from ? undefined : { token: t, from: '' })} />
        ))}
      </Pool>
    </div>
  );
}

export function CategorizeBody({ a, marks, exam }: BodyProps) {
  const q = a.q;
  const [sel, setSel] = useState<Drag>();
  if (q.type !== 'categorize') return null;
  const locked = !!marks;
  const markFor = (item: string) => marks?.[q.items.findIndex((i) => i.label === item)];
  const put = (d: Drag, bucket: string | undefined) => {
    edit((x) => x.sort(d.token, bucket));
    setSel(undefined);
  };
  const tok = (item: string, from: string) => (
    <span key={item} className={`pbq-cat-item ${markClass(markFor(item))}`} onClick={(e) => e.stopPropagation()}>
      <Token token={item} from={from} locked={locked} selected={sel?.token === item} onSelect={() => setSel(sel?.token === item ? undefined : { token: item, from })} />
      {from && <Feedback mark={markFor(item)} exam={exam} />}
    </span>
  );
  const unsorted = a.items.filter((i) => !a.sorted.has(i));
  return (
    <div className="pbq-two" onClick={() => setSel(undefined)}>
      <div className="pbq-buckets">
        {q.buckets.map((b) => (
          <DropZone key={b} label={`Category: ${b}`} className="pbq-bucket" armed={!!sel && !locked} onDrop={(d) => !locked && put(d, b)} onClick={() => sel && !locked && put(sel, b)}>
            <h4>{b}</h4>
            <div className="pbq-tokens col">{a.items.filter((i) => a.sorted.get(i) === b).map((i) => tok(i, b))}</div>
          </DropZone>
        ))}
      </div>
      <Pool label="Items" onDrop={(d) => !locked && put(d, undefined)} hasSel={!!sel?.from}>
        {unsorted.map((i) => tok(i, ''))}
        {!unsorted.length && <span className="muted small">All items sorted.</span>}
      </Pool>
    </div>
  );
}

export function OrderBody({ a, marks, exam }: BodyProps) {
  const [dragFrom, setDragFrom] = useState<number>();
  if (a.q.type !== 'order') return null;
  const locked = !!marks;
  const n = a.order.length;
  return (
    <ol className="pbq-order">
      {a.order.map((step, i) => {
        const m = marks?.[i];
        return (
          <li
            key={step}
            className={`${markClass(m)} ${dragFrom === i ? 'dragging' : ''}`}
            draggable={!locked}
            onDragStart={(e) => {
              setDragFrom(i);
              setDrag(e, { token: step, from: String(i) });
            }}
            onDragEnd={() => setDragFrom(undefined)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const d = getDrag(e);
              if (d && !locked) edit((x) => x.move(Number(d.from), i));
              setDragFrom(undefined);
            }}
          >
            <span className="pbq-pos">{i + 1}</span>
            <span className="pbq-step">
              <Inline text={step} />
              <Feedback mark={m} exam={exam} />
            </span>
            {!locked && (
              <span className="pbq-move">
                <button type="button" aria-label={`Move "${step}" up`} disabled={i === 0} onClick={() => edit((x) => x.move(i, i - 1))}>
                  ▲
                </button>
                <button type="button" aria-label={`Move "${step}" down`} disabled={i === n - 1} onClick={() => edit((x) => x.move(i, i + 1))}>
                  ▼
                </button>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function FillBody({ a, marks, exam }: BodyProps) {
  const q = a.q;
  if (q.type !== 'fill') return null;
  const locked = !!marks;
  let k = 0;
  return (
    <div className="pbq-fill-wrap">
      <table className="pbq-fill">
        <thead>
          <tr>
            <th>{q.rowHeading ?? ''}</th>
            {q.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {q.rows.map((r, ri) => (
            <tr key={r.label}>
              <th scope="row">
                <Inline text={r.label} />
              </th>
              {r.blanks.map((b, ci) => {
                const m = marks?.[k++];
                const value = a.values[ri]?.[ci] ?? '';
                const label = `${r.label}: ${q.columns[ci]}`;
                return (
                  <td key={ci} className={markClass(m)}>
                    {b.kind === 'select' ? (
                      <select aria-label={label} value={value} disabled={locked} onChange={(e) => edit((x) => x.fill(ri, ci, e.target.value))}>
                        <option value="">Choose…</option>
                        {b.options!.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        aria-label={label}
                        value={value}
                        disabled={locked}
                        spellCheck={false}
                        autoComplete="off"
                        className={b.kind === 'ipv6' ? 'wide' : ''}
                        onChange={(e) => edit((x) => x.fill(ri, ci, e.target.value))}
                      />
                    )}
                    {m && !exam && !m.ok && <div className="fix">{m.expected}</div>}
                    {m && !exam && m.why && <div className="why"><Inline text={m.why} /></div>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The symbol for a lab device spec: a PC with a radio is a laptop, a switch set up with `ip routing` is multilayer. */
function specIcon(d: LabPbq['topology']['devices'][number]): IconKind {
  if (d.kind === 'pc' && d.wireless) return 'laptop';
  if (d.kind === 'switch' && /^\s*ip routing\s*$/m.test(d.config ?? '')) return 'l3switch';
  return d.kind;
}

/** The lab topology as a diagram: click a device to open its console. */
function Diagram({ q, active, onPick }: { q: LabPbq; active: string; onPick: (hostname: string) => void }) {
  const at = new Map(q.topology.devices.map((d) => [d.hostname, d.at]));
  const kinds = new Map(q.topology.devices.map((d) => [d.hostname, d.kind]));
  const xs = q.topology.devices.map((d) => d.at[0]);
  const ys = q.topology.devices.map((d) => d.at[1]);
  const pad = 60;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad / 1.5;
  const w = Math.max(...xs) - minX + pad;
  const h = Math.max(...ys) - minY + pad;
  return (
    <svg className="pbq-diagram" viewBox={`${minX} ${minY} ${w} ${h}`} role="group" aria-label="Topology">
      {q.topology.links.map(([l, r, fitted]) => {
        const [ha, ia] = l.split(' ');
        const [hb, ib] = r.split(' ');
        // Like devices (switch to switch, router to PC) take a crossover, drawn dashed.
        const isSwitch = (h: string | undefined) => kinds.get(h!) === 'switch';
        const cable = fitted ?? (isSwitch(ha) === isSwitch(hb) ? 'crossover' : 'straight');
        const A = at.get(ha!)!;
        const B = at.get(hb!)!;
        // Port names sit a fixed distance from each device, clear of its symbol and name.
        const len = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
        const flat = Math.abs(B[0] - A[0]) >= Math.abs(B[1] - A[1]);
        const t = Math.min(0.45, (flat ? 66 : 56) / len);
        const lerp = (k: number) => [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k] as const;
        const port = (x: number, y: number, name: string | undefined) =>
          flat ? (
            <text x={x} y={y - 6} className="pbq-port">
              {name}
            </text>
          ) : (
            <text x={x + 6} y={y + 4} className="pbq-port side">
              {name}
            </text>
          );
        const [ax, ay] = lerp(t);
        const [bx, by] = lerp(1 - t);
        return (
          <g key={`${l}-${r}`}>
            <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} className={`pbq-link ${cable}`}>
              <title>{cable === 'crossover' ? 'Crossover cable' : 'Straight-through cable'}</title>
            </line>
            {port(ax, ay, ia)}
            {port(bx, by, ib)}
          </g>
        );
      })}
      {q.topology.devices.map((d) => (
        <g
          key={d.hostname}
          className={`pbq-node ${d.kind} ${active === d.hostname ? 'active' : ''}`}
          transform={`translate(${d.at[0]} ${d.at[1]})`}
          role="button"
          tabIndex={0}
          aria-label={`Open ${d.hostname} console`}
          onClick={() => onPick(d.hostname)}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(d.hostname)}
        >
          <rect x={-40} y={-30} width={80} height={66} rx={10} />
          <DeviceIcon kind={specIcon(d)} size={56} x={-28} y={-27} />
          <text y={28} className="name">
            {d.hostname}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function LabBody({ a, marks, exam }: BodyProps) {
  const q = a.q as LabPbq;
  const run = a.run!;
  const first = q.topology.devices.find((d) => d.kind !== 'switch')?.hostname ?? q.topology.devices[0]!.hostname;
  const [active, setActive] = useState(first);
  const shells = useMemo(() => new Map<Device, Shell>(), [run]);
  const device = run.device(active);
  if (!shells.has(device)) shells.set(device, createShell(device));
  // A stable callback, so the terminal is not rebuilt on every render.
  const onCommand = useRef(() => edit((x) => x.noteCommand())).current;
  const locked = !!marks;
  const taskMarks = marks?.slice(0, q.tasks.length);
  const questionMarks = marks?.slice(q.tasks.length);

  return (
    <div className="pbq-lab">
      <div className="pbq-lab-left">
        <Diagram q={q} active={active} onPick={setActive} />
        {q.addressing && (
          <details className="pbq-addressing" open={!exam}>
            <summary>Addressing</summary>
            <table>
              <tbody>
                {q.addressing.map((r) => (
                  <tr key={`${r.device}-${r.interface}`}>
                    <td>{r.device}</td>
                    <td>{r.interface}</td>
                    <td className="mono">{r.address}</td>
                    <td className="muted">{[r.gateway && `gw ${r.gateway}`, r.note].filter(Boolean).join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
        {q.tasks.length > 0 && (
          <section className="pbq-tasks">
            <h4>Requirements</h4>
            <ul>
              {q.tasks.map((t, i) => {
                const m = taskMarks?.[i];
                return (
                  <li key={i} className={markClass(m)}>
                    <span className="tick" aria-hidden>
                      {m ? (m.ok ? '✓' : '✗') : '○'}
                    </span>
                    <span>
                      <Inline text={t.text} />
                      {m && !m.ok && !exam && t.hint && (
                        <div className="why">
                          <Inline text={t.hint} />
                        </div>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {q.questions.length > 0 && (
          <section className="pbq-questions">
            <h4>Questions</h4>
            {q.questions.map((x, i) => {
              const m = questionMarks?.[i];
              return (
                <label key={i} className={`pbq-question ${markClass(m)}`}>
                  <span>
                    <Inline text={x.label} />
                  </span>
                  <select aria-label={x.label} value={a.picks[i] ?? ''} disabled={locked} onChange={(e) => edit((y) => y.pick(i, e.target.value === '' ? undefined : Number(e.target.value)))}>
                    <option value="">Choose…</option>
                    {x.options.map((o, oi) => (
                      <option key={oi} value={oi}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <Feedback mark={m} exam={exam} />
                </label>
              );
            })}
          </section>
        )}
      </div>
      <div className="pbq-lab-console">
        <div className="pbq-console-tabs" role="tablist" aria-label="Consoles">
          {q.topology.devices.map((d) => (
            <button key={d.hostname} role="tab" aria-selected={active === d.hostname} className={active === d.hostname ? 'active' : ''} onClick={() => setActive(d.hostname)}>
              {d.hostname}
            </button>
          ))}
        </div>
        <DeviceTerminal key={`${active}-${run.lab.id}-${q.id}`} device={device} shell={shells.get(device)} onCommand={onCommand} />
      </div>
    </div>
  );
}

export function Body(props: BodyProps) {
  switch (props.a.q.type) {
    case 'match':
      return <MatchBody {...props} />;
    case 'categorize':
      return <CategorizeBody {...props} />;
    case 'order':
      return <OrderBody {...props} />;
    case 'fill':
      return <FillBody {...props} />;
    case 'lab':
      return <LabBody {...props} />;
  }
}
