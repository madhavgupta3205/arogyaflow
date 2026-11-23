// Response shapes of the §17 routes (and the approved §17 additions) used by the client.
import type {
  Band,
  ChipKey,
  Confidence,
  DeptCode,
  DoctorStatus,
  Duration,
  FusionStatus,
  Gender,
  Lane,
  LlmStatus,
  RedFlagKey,
  Role,
  Severity,
  TestOrderStatus,
  VisitOutcome,
  VisitStatus,
  VisitTag,
} from '@/lib/domain';
import type { LookupVisit, TriageInputBody } from '@/lib/registration';
import type { WaitEstimate } from '@/lib/slip';

export interface User {
  id: string;
  email: string;
  role: Role;
  name: string;
  doctorId?: string;
}

export interface Department {
  code: DeptCode;
  name: string;
  nameHi: string;
}

export interface Room {
  code: string;
  name: string;
  nameHi: string;
  type: string;
  deptCode?: DeptCode | null;
}

export interface Settings {
  maxWaitMinutes: number;
  missedRejoinMinutes: number;
  reviewReservationMinutes: number;
  maxRejoins: number;
  followUpLookbackDays: number;
  registrationCloseTime: string;
  llmTimeoutMs: number;
}

export interface CatalogueTest {
  key: string;
  name: string;
  category: 'LAB' | 'RADIOLOGY';
  location: string;
}

export interface TriageResult extends TriageInputBody {
  symptoms: ChipKey[];
  redFlags: RedFlagKey[];
  reasons: string[];
  suggestedBand: Band;
  confidence: Confidence;
  llmStatus: LlmStatus;
  llmRaw?: unknown;
  summaryEn?: string;
  ms: number;
}

/** POST /triage/preview: the result plus the server's signed token (Prompt 9). */
export interface TriagePreview extends TriageResult {
  previewToken: string;
  previewExpiresAt: string;
}

export interface PatientInfo {
  name: string;
  age: number;
  gender: Gender;
}

export interface Patient extends PatientInfo {
  _id: string;
  phone: string;
}

export interface LookupResponse {
  patient?: Patient;
  recentVisits: LookupVisit[];
  activeVisitsToday: LookupVisit[];
}

export interface VisitNotes {
  chiefComplaint?: string;
  notes?: string;
  advice?: string;
}

export interface Visit {
  _id: string;
  publicId: string;
  deptCode: DeptCode;
  lane: Lane;
  status: VisitStatus;
  outcome?: string;
  token?: string;
  reviewToken?: string;
  date: string;
  band: Band;
  tags: VisitTag[];
  arrivalAt: string;
  calledAt?: string;
  roomCode?: string;
  missedAt?: string;
  rejoinCount: number;
  preferredDoctorId?: string;
  reviewReservedUntil?: string;
  reviewValidUntil?: string;
  doctorId?: string;
  consultStartAt?: string;
  consultEndAt?: string;
  referredFromVisitId?: string;
  consult?: VisitNotes;
  review?: VisitNotes;
  /** §10.4 / §16 fusion of the MRI + PET pair (Prompt 10). */
  fusionStatus: FusionStatus;
  fusion?: FusionResult;
  triage: {
    chips: ChipKey[];
    freeText?: string;
    duration: Duration;
    severity: Severity;
    symptoms: ChipKey[];
    redFlags: RedFlagKey[];
    reasons: string[];
    suggestedBand: Band;
    confidence: Confidence;
    llmStatus: LlmStatus;
    summaryEn?: string;
    changedByStaff: boolean;
    changeReason?: string;
  };
}

export interface Slip {
  token: string;
  deptCode: DeptCode;
  deptName: string;
  deptNameHi: string;
  lane: Lane;
  issuedAt: string;
  publicId: string;
  patientPath: string;
  estimate: WaitEstimate | null;
  maxWaitMinutes: number;
  preferredDoctorName?: string | null;
  reviewReservedUntil?: string | null;
}

export interface QueueRow {
  id: string;
  publicId: string;
  token: string | null;
  lane: Lane;
  status: VisitStatus;
  band: Band;
  tags: VisitTag[];
  arrivalAt: string;
  patient: PatientInfo | null;
  rejoinCount: number;
  confidence?: Confidence;
  redFlags: RedFlagKey[];
  /** §17 addition (Prompt 6): first triage reason. */
  topReason: string | null;
  preferredDoctorId: string | null;
  reviewReservedUntil: string | null;
  waitMinutes: number;
  capped?: boolean;
  ahead?: number;
  estimate?: WaitEstimate;
}

export interface CalledRow extends QueueRow {
  calledAt: string | null;
  roomCode: string | null;
  roomName: string | null;
  doctorName: string | null;
}

export interface MissedRow extends QueueRow {
  missedAt: string | null;
  rejoinDeadline: string | null;
}

export interface QueueView {
  dept: DeptCode;
  newLane: QueueRow[];
  reviewLane: QueueRow[];
  missed: MissedRow[];
  called: CalledRow[];
  counters: {
    newWaiting: number;
    reviewWaiting: number;
    missed: number;
    called: number;
    inConsult: number;
    doctorsAvailable: number;
    activeDoctors: number;
    paused: boolean;
  };
}

export interface RosterRow {
  id: string;
  doctorId: string;
  doctorName: string;
  deptCode: DeptCode | null;
  roomCode: string;
  roomName: string;
  status: DoctorStatus;
  currentToken: string | null;
  currentStatus: VisitStatus | null;
  /** §17 additions (Prompt 6): the doctor's CALLED / IN_CONSULT visit and "Seen today". */
  currentVisitId: string | null;
  seenToday: number;
}

export interface Doctor {
  _id: string;
  name: string;
  deptCode: DeptCode;
}

export interface HandoffItem {
  visitId: string;
  at: string;
  patient: PatientInfo | null;
  deptCode: DeptCode;
  redFlags: RedFlagKey[];
  staffName: string | null;
}

export interface SearchTest {
  testKey: string;
  status: TestOrderStatus;
  locationCode: string;
}

export interface SearchResult {
  visit: Visit;
  patient: Patient | null;
  tests: SearchTest[];
  preferredDoctorName: string | null;
}

export interface ResultFile {
  path: string;
  mimeType: string;
  originalName: string;
  size: number;
}

export interface TestOrder {
  _id: string;
  visitId: string;
  testKey: string;
  category: 'LAB' | 'RADIOLOGY';
  status: TestOrderStatus;
  /** §16 addition (Prompt 8 review): the visit's token when the test was ordered. */
  token: string;
  locationCode: string;
  orderedAt: string;
  note?: string;
  files: ResultFile[];
  completedAt?: string;
  resultNote?: string;
  cancelReason?: string;
}

export interface FusionMetrics {
  entropy: number;
  ssim: number;
  mutualInformation: number;
  qabf: number;
}

export interface FusionResult {
  imagePath: string;
  metrics: FusionMetrics;
  model: string;
  ms: number;
  /** Unique per run (Prompt 10 fixes): the fused-image cache key. */
  runId?: string;
  /** The MRI and PET files this image was fused from. */
  sources?: { mri: FusionSource; pet: FusionSource };
}

/** One side of the fused pair: the order and the stored file name (§9.5 "first image"). */
export interface FusionSource {
  orderId: string;
  filename: string;
  mimeType: string;
}

export interface VisitDetail {
  visit: Visit;
  patient: Patient | null;
  tests: TestOrder[];
  /** §17 addition (Prompt 10): the MRI and PET files that are fused; null without a pair (E22). */
  fusionSources: { mri: FusionSource; pet: FusionSource } | null;
  /** DOCTOR only (§4.2): earlier visits of the patient, newest first, and their tests. */
  history?: Visit[];
  historyTests?: TestOrder[];
}

export interface RegisterBody {
  patient: { name: string; age: number; gender: Gender; phone: string };
  deptCode: DeptCode;
  followUp: boolean;
  triageInput: TriageInputBody;
  triageResult: TriageResult;
  finalBand: Band;
  changeReason?: string;
  redFlagOverrideReason?: string;
  /** The preview's signed token; the server requires it for every llmStatus. */
  previewToken?: string;
}

// ---- §17.9 public routes (no auth; no personal data) ----

/** §13 F1 public lane names; same mapping as the slip. */
export type PublicLane = 'URGENT_CARE' | 'GENERAL' | 'REPORTS_REVIEW';

export interface PublicPlace {
  code: string;
  name: string;
  nameHi: string;
  floor: string;
}

export type TimelineEvent =
  | 'REGISTERED'
  | 'CHECKED_IN'
  | 'CALLED'
  | 'CONSULT_STARTED'
  | 'MISSED'
  | 'TESTS_ORDERED'
  | 'TEST_DONE'
  | 'TEST_CANCELLED'
  | 'COMPLETED';

/** GET /public/visit/:publicId (§17.9 + Prompt 4/7 additions). */
export interface PublicVisitCard {
  publicId: string;
  token: string | null;
  dept: { code: DeptCode; name: string; nameHi: string };
  lane: Lane;
  publicLane: PublicLane;
  status: VisitStatus;
  outcome: VisitOutcome | null;
  ahead: number | null;
  almostTurn: boolean;
  estimate: WaitEstimate | null;
  room: PublicPlace | null;
  doctorName: string | null;
  tests: { testKey: string; name: string; status: TestOrderStatus; location: PublicPlace | null }[];
  timeline: { event: TimelineEvent; at: string; testKey?: string }[];
  reviewValidUntil: string | null;
  maxWaitMinutes: number;
  rejoinUntil: string | null;
  advice: string | null;
}

/** §12.2 / E26: the old link after a referral. */
export interface PublicRedirect {
  redirectTo: string;
}

export interface TvCall {
  token: string;
  lane: Lane;
  roomCode: string;
  roomName: string;
  roomNameHi: string;
  calledAt: string;
}

export interface TvColumn {
  dept: DeptCode;
  name: string;
  nameHi: string;
  lastCalls: TvCall[];
  nextUrgent: string[];
  nextGeneral: string[];
  nextReview: string[];
  onBreak: boolean;
}

/** GET /public/tv (§17.9 + Prompt 7 additions). */
export interface TvBoard {
  depts: TvColumn[];
  settings: { maxWaitMinutes: number; reviewInterleave: number; ttsOrder: string[] };
}

export interface RuleText {
  title: string;
  body: string;
}

/** GET /public/rules (§13 F6). */
export interface PublicRule {
  key: string;
  mechanism: string | null;
  en: RuleText;
  hi: RuleText;
}

/** §15 `visit:called` payload (Prompt 7 adds roomCode). */
export interface VisitCalledPayload {
  token: string;
  roomCode: string;
  roomName: string;
  dept: DeptCode;
  lane: Lane;
}

// §17.7 Diagnostics (Prompt 8).
export type TestCategory = CatalogueTest['category'];

/** GET /tests/worklist row (§9.4 columns), already in §9.4 order. */
export interface WorklistItem {
  orderId: string;
  visitId: string;
  token: string;
  band: Band;
  patient: { name: string; age: number; gender: Gender } | null;
  testKey: string;
  testName: string;
  category: TestCategory;
  locationCode: string;
  note: string | null;
  orderedBy: string | null;
  orderedAt: string;
  waitingMinutes: number;
}

/** §17 addition (Prompt 8) GET /tests/completed-today row, newest first. */
export interface CompletedTodayItem {
  orderId: string;
  visitId: string;
  token: string;
  patient: { name: string; age: number } | null;
  testKey: string;
  testName: string;
  category: TestCategory;
  completedAt: string;
  completedBy: string | null;
  fileCount: number;
  resultNote: string | null;
  /** §17 addition (Prompt 10): the visit's fusion status, for the §11.4 chip. */
  fusionStatus: FusionStatus;
}

// §17 GET /visits/:id/summary (§8A.12; Prompt 12): the structured case history built by
// code from the records (§8A.5). `summary` / `stale` belong to the Phase 2 AI layer.
export interface CaseRefLink {
  /** Null when the other end isn't one of the listed visits. */
  ref: string | null;
  visitId: string;
  dept: DeptCode;
  lane: Lane;
  status: VisitStatus;
  outcome: VisitOutcome | null;
  /** The other end is the visit being seen now. */
  current: boolean;
}

export interface CaseCounts {
  visits: number;
  /** IST `YYYY-MM-DD`. */
  firstDate: string;
  lastDate: string;
  byDept: { dept: DeptCode; count: number }[];
  /** Visits left out by `summaryMaxVisits`. */
  omitted: number;
}

export interface CaseTimelineEntry {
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
  /** Ref of the first visit of its referral chain (E34). */
  chain: string;
  referredFrom: CaseRefLink | null;
  referredTo: CaseRefLink | null;
}

export interface CaseTestFact {
  ref: string;
  visitId: string;
  orderId: string;
  testKey: string;
  name: string;
  orderedAt: string;
  status: TestOrderStatus;
  completedAt?: string;
  resultNote?: string;
  cancelReason?: string;
  fileCount: number;
}

interface CaseOpenBase {
  ref: string;
  visitId: string;
  date: string;
}
export type CaseOpenItem =
  | (CaseOpenBase & { kind: 'TEST_PENDING'; testName: string })
  | (CaseOpenBase & { kind: 'REVIEW_EXPIRED' })
  | (CaseOpenBase & {
      kind: 'REFERRAL_NOT_COMPLETED';
      targetDept: DeptCode;
      targetRef: string | null;
    })
  | (CaseOpenBase & { kind: 'RED_FLAG'; redFlags: RedFlagKey[]; redirected: boolean });

export interface CaseNotRecorded {
  ref: string;
  visitId: string;
  field: 'chiefComplaint' | 'notes' | 'advice' | 'resultNote';
  testName?: string;
}

export interface CaseFacts {
  counts: CaseCounts;
  timeline: CaseTimelineEntry[];
  tests: CaseTestFact[];
  openItems: CaseOpenItem[];
  notRecorded: CaseNotRecorded[];
}

export interface CaseHistoryResponse {
  firstVisit: boolean;
  facts: CaseFacts | null;
  summary: null;
  stale: boolean;
}

// ---- Prompt 13: §20.2 stats, §20.1 audit, §19 demo ----

export type WaitGroup = 'URGENT' | 'PRIORITY' | 'ROUTINE' | 'REVIEW';
export interface WaitStat {
  called: number;
  avgMinutes: number | null;
  maxMinutes: number | null;
}
export interface StatsBlock {
  counts: {
    registered: number;
    seen: number;
    waiting: number;
    referred: number;
    emergency: number;
    noShows: number;
  };
  waits: Record<WaitGroup, WaitStat>;
  capped: number;
  bandChanges: { staff: number; doctors: number };
  specificCalls: number;
  triage: {
    total: number;
    confidence: Record<'HIGH' | 'MEDIUM' | 'LOW', number>;
    confidencePct: Record<'HIGH' | 'MEDIUM' | 'LOW', number | null>;
    llm: { ok: number; failed: number; skipped: number };
    fallbackPct: number | null;
  };
  consult: Record<Lane, { count: number; avgMinutes: number | null }>;
}
export interface TodayStats extends StatsBlock {
  date: string;
  dept: DeptCode | null;
  maxWaitMinutes: number;
  generatedAt: string;
  byDept?: Record<DeptCode, StatsBlock>;
}

export type AuditAction =
  | 'BAND_CHANGED'
  | 'CALL_SPECIFIC'
  | 'RED_FLAG_OVERRIDDEN'
  | 'REDIRECT_EMERGENCY'
  | 'REJOIN'
  | 'NOT_HERE'
  | 'REFERRAL'
  | 'ROSTER_CHANGED'
  | 'TEST_CANCELLED'
  | 'CHECK_IN'
  | 'CALL_NEXT'
  | 'SUMMARY_GENERATED'
  | 'SUMMARY_COPIED_TO_NOTES';
export interface AuditItem {
  _id: string;
  at: string;
  actorUserId: string;
  actorRole: Role;
  actorName: string | null;
  action: AuditAction;
  visitId?: string;
  token: string | null;
  deptCode: DeptCode | null;
  reason?: string;
  details: Record<string, unknown>;
  isSimulated: boolean;
}
export interface AuditPage {
  items: AuditItem[];
  page: number;
  limit: number;
  total: number;
}

export interface DemoConfig {
  arrivalIntervalSec: number;
  bandMix: Record<Band, number>;
  redFlagPct: number;
  deptMix: Record<DeptCode, number>;
  realTriage: boolean;
  autoDoctors: boolean;
  autoTechnician: boolean;
  autoCheckIn: boolean;
}
export type DemoDriver = 'HUMAN' | 'BOT' | 'NOT_ACTING' | 'NO_BOTS';
export interface DemoDoctor {
  doctorId: string;
  name: string;
  dept: DeptCode;
  roomCode: string;
  status: DoctorStatus;
  token: string | null;
  patientSimulated: boolean | null;
  driver: DemoDriver;
}
export interface DemoStatus {
  running: boolean;
  startedAt: string | null;
  config: DemoConfig;
  defaults: DemoConfig;
  preloadCount: number;
  preload: { done: number; total: number; running: boolean; startedAt: string } | null;
  activity: {
    arrivals: number;
    emergencies: number;
    calls: number;
    notHere: number;
    consultsCompleted: number;
    testsOrdered: number;
    testsCompleted: number;
    checkIns: number;
    skipped: number;
  };
  errors: { at: string; action: string; message: string }[];
  simulated: { patients: number; visits: number; byStatus: Partial<Record<VisitStatus, number>> };
  doctors: DemoDoctor[];
  datasetPairs: number;
  afterClose: boolean;
  opdCloseTime: string;
}
export interface DemoResetResult {
  deleted: {
    visits: number;
    patients: number;
    testOrders: number;
    auditEntries: number;
    caseSummaries: number;
    uploadFolders: number;
    doctorsFreed: number;
  };
  status: DemoStatus;
}
