import type {
  Band,
  DeptCode,
  FusionStatus,
  Lane,
  VisitOutcome,
  VisitStatus,
} from '../../models/enums.js';

// PRD §8A.4 / §8A.5 types. The structured case history (Prompt 12, phase 1) is built from
// these; the LLM layer (§8A.6, Phase 2) will take the same `SummaryInput` as its prompt
// data and the same `refMap`, so its citations resolve to the same V-refs as the facts.

type Id = { toString(): string };

/** What the loader reads from Mongo (structural, so lean docs and test objects both fit). */
export interface SourceVisit {
  _id: Id;
  deptCode: DeptCode;
  lane: Lane;
  status: VisitStatus;
  outcome?: VisitOutcome | null;
  band: Band;
  arrivalAt: Date;
  doctorId?: Id | null;
  triage: { symptoms?: string[]; redFlags?: string[]; summaryEn?: string | null };
  consult?: { chiefComplaint?: string | null; notes?: string | null; advice?: string | null };
  review?: { chiefComplaint?: string | null; notes?: string | null; advice?: string | null };
  fusionStatus?: FusionStatus;
  referredFromVisitId?: Id | null;
  referredToVisitId?: Id | null;
}

export interface SourceTest {
  _id: Id;
  visitId: Id;
  testKey: string;
  status: 'ORDERED' | 'COMPLETED' | 'CANCELLED';
  orderedAt: Date;
  completedAt?: Date | null;
  resultNote?: string | null;
  cancelReason?: string | null;
  files?: { originalName: string }[];
}

export interface SummarySource {
  /** Age and gender only: no name or phone ever enters the input (§8A.4). */
  patient: { age: number; gender: string };
  current: SourceVisit;
  /** Every other visit of the patient, any status (referral links need the excluded ones). */
  others: SourceVisit[];
  /** Test orders of `others`. */
  tests: SourceTest[];
  /** Doctor id → display name. */
  doctorNames: Record<string, string>;
  /** testKey → catalogue name. */
  testNames: Record<string, string>;
}

export interface SummarySettings {
  summaryMaxVisits: number;
  summaryLookbackDays: number;
  summaryFieldCharLimit: number;
}

/** A link to the other end of a referral. `ref` is null when that visit isn't included. */
export interface RefLink {
  ref: string | null;
  visitId: string;
  dept: DeptCode;
  lane: Lane;
  status: VisitStatus;
  outcome: VisitOutcome | null;
  /** The other end is the visit being seen now. */
  current: boolean;
}

export interface InputTest {
  orderId: string;
  testKey: string;
  name: string;
  status: SourceTest['status'];
  orderedAt: string;
  completedAt?: string;
  resultNote?: string;
  cancelReason?: string;
  /** File names only: report contents are never read (§8A.4). */
  files: string[];
}

export interface InputVisit {
  ref: string;
  visitId: string;
  /** IST date `YYYY-MM-DD`. */
  date: string;
  arrivalAt: string;
  dept: DeptCode;
  doctor: string | null;
  lane: Lane;
  band: Band;
  status: VisitStatus;
  outcome: VisitOutcome | null;
  symptoms: string[];
  redFlags: string[];
  triageSummary?: string;
  chiefComplaint?: string;
  notes?: string;
  advice?: string;
  reviewNotes?: string;
  reviewAdvice?: string;
  tests: InputTest[];
  fusionStatus: FusionStatus;
  referredFrom: RefLink | null;
  referredTo: RefLink | null;
}

export interface SummaryInput {
  patient: { age: number; gender: string };
  current: {
    date: string;
    dept: DeptCode;
    lane: Lane;
    band: Band;
    symptoms: string[];
    redFlags: string[];
    triageSummary?: string;
  };
  /** Newest first. */
  visits: InputVisit[];
}

export interface BuiltInput {
  input: SummaryInput;
  /** No includable previous visit: no summary and (Phase 2) no LLM call (E30). */
  firstVisit: boolean;
  /** `V1` = the oldest included visit. */
  refMap: Record<string, string>;
  includedVisitIds: string[];
  /** Includable visits left out by `summaryMaxVisits` ("Older visits not included"). */
  omitted: number;
  /** SHA-256 of the canonical input JSON (§8A.9), for the Phase 2 cache / "Out of date". */
  inputHash: string;
}

// ---- §8A.5 facts (all computed by code) ----

export interface DeptCount {
  dept: DeptCode;
  count: number;
}

export interface Counts {
  visits: number;
  firstDate: string;
  lastDate: string;
  byDept: DeptCount[];
  omitted: number;
}

export interface TimelineEntry {
  ref: string;
  visitId: string;
  date: string;
  dept: DeptCode;
  doctor: string | null;
  lane: Lane;
  band: Band;
  status: VisitStatus;
  outcome: VisitOutcome | null;
  chiefComplaint?: string;
  /** Ref of the first visit of its referral chain (E34); the entry's own ref if none. */
  chain: string;
  referredFrom: RefLink | null;
  referredTo: RefLink | null;
}

export interface TestFact {
  ref: string;
  visitId: string;
  orderId: string;
  testKey: string;
  name: string;
  orderedAt: string;
  status: SourceTest['status'];
  completedAt?: string;
  resultNote?: string;
  cancelReason?: string;
  fileCount: number;
}

export type OpenItem =
  | { kind: 'TEST_PENDING'; ref: string; visitId: string; date: string; testName: string }
  | { kind: 'REVIEW_EXPIRED'; ref: string; visitId: string; date: string }
  | {
      kind: 'REFERRAL_NOT_COMPLETED';
      ref: string;
      visitId: string;
      date: string;
      targetDept: DeptCode;
      targetRef: string | null;
    }
  | {
      kind: 'RED_FLAG';
      ref: string;
      visitId: string;
      date: string;
      redFlags: string[];
      /** Sent to Emergency (outcome EMERGENCY) rather than kept in OPD. */
      redirected: boolean;
    };

export type NotRecordedField = 'chiefComplaint' | 'notes' | 'advice' | 'resultNote';

export interface NotRecorded {
  ref: string;
  visitId: string;
  field: NotRecordedField;
  testName?: string;
}

export interface Facts {
  counts: Counts;
  timeline: TimelineEntry[];
  tests: TestFact[];
  openItems: OpenItem[];
  notRecorded: NotRecorded[];
}
