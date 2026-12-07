import type { DomainId, LabTopology, Objective, AddressingRow } from '../labs/types';

/**
 * Performance-based questions (PBQs): hands-on items scored with partial credit, one point per
 * slot, item, blank, position, task or question.
 *
 * - `match`: drag answers from a pool into slots. Some tokens are distractors.
 * - `order`: put the steps of a process in order.
 * - `categorize`: sort items into buckets.
 * - `fill`: a table of blanks to type into or pick from (subnetting, port numbers, reading an exhibit).
 * - `lab`: a live network built by the simulator. Configure it from the real IOS CLI (graded by the
 *   lab checks) and/or investigate it with show commands and answer questions.
 */
export type PbqType = 'match' | 'order' | 'categorize' | 'fill' | 'lab';

export const PBQ_TYPES: Record<PbqType, string> = {
  match: 'Drag and drop',
  order: 'Ordering',
  categorize: 'Categorize',
  fill: 'Fill in the table',
  lab: 'CLI simulation',
};

interface PbqBase {
  id: string;
  title: string;
  domain: DomainId;
  /** The v2.0 blueprint objective, such as "1.6". */
  objective: string;
  /** What to do. `code` spans and **bold** are rendered. */
  prompt: string;
  /** Monospaced exhibit shown beside the task: command output, a config, a JSON document. */
  exhibit?: string;
  /** Shown after checking: the idea behind the whole question. */
  explain: string;
  /** Labs in the main catalog that practise the topic, by id. */
  labs?: string[];
}

export interface MatchSlot {
  label: string;
  /** The token that belongs here, or several that are all accepted. */
  answer: string | string[];
  why?: string;
}

export interface MatchPbq extends PbqBase {
  type: 'match';
  /** Heading over the token pool. */
  poolLabel: string;
  /** Every token, answers and distractors alike. */
  tokens: string[];
  slots: MatchSlot[];
  /** A token can be placed in more than one slot. */
  reuse?: boolean;
}

export interface OrderPbq extends PbqBase {
  type: 'order';
  /** The steps, in the correct order. */
  steps: { label: string; why?: string }[];
}

export interface CategorizePbq extends PbqBase {
  type: 'categorize';
  buckets: string[];
  items: { label: string; bucket: string; why?: string }[];
}

/**
 * How a blank is compared:
 * - `ip`: a dotted IPv4 address, spaces ignored.
 * - `ipv6`: an IPv6 address in any valid form (leading zeros, `::`, case).
 * - `mask`: a subnet mask in either form: "255.255.255.192", "/26" or "26".
 * - `number`: an integer; "1,024" and "1024" are the same.
 * - `numbers`: a set of integers in any order, such as ports "20, 21".
 * - `text`: case and spacing ignored.
 * - `select`: picked from `options`.
 */
export type BlankKind = 'ip' | 'ipv6' | 'mask' | 'number' | 'numbers' | 'text' | 'select';

export interface Blank {
  kind: BlankKind;
  /** The accepted answer, or several. */
  answer: string | string[];
  /** For `select`. */
  options?: string[];
  why?: string;
}

export interface FillPbq extends PbqBase {
  type: 'fill';
  /** Column headings for the blanks, left to right. */
  columns: string[];
  /** Heading over the row labels. */
  rowHeading?: string;
  rows: { label: string; blanks: Blank[] }[];
}

export interface LabQuestion {
  label: string;
  options: string[];
  /** Index into `options`. */
  answer: number;
  why?: string;
}

export interface LabPbq extends PbqBase {
  type: 'lab';
  topology: LabTopology;
  addressing?: AddressingRow[];
  /** Configuration tasks, each graded by a lab check. */
  tasks: Objective[];
  /** Questions answered from what the show commands reveal. */
  questions: LabQuestion[];
  /** The model answer: commands per device, as the lab catalog writes them. */
  solution: Record<string, string>;
}

export type Pbq = MatchPbq | OrderPbq | CategorizePbq | FillPbq | LabPbq;

/** One point: whether it was earned, what was expected and why. */
export interface PbqMark {
  /** What the point is for: a slot label, an item, a blank's row and column. */
  label: string;
  ok: boolean;
  /** The correct answer, in words. */
  expected: string;
  /** What the candidate gave, if anything. */
  given?: string;
  why?: string;
}

export interface PbqScore {
  earned: number;
  total: number;
  marks: PbqMark[];
}
