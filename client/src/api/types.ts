// Response shapes of the §17 routes (and the approved §17 additions) used by the client.
import type {
  Band,
  ChipKey,
  Confidence,
  DeptCode,
  DoctorStatus,
  Duration,
  Gender,
  Lane,
  LlmStatus,
  RedFlagKey,
  Role,
  Severity,
  TestOrderStatus,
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
  locationCode: string;
  orderedAt: string;
  note?: string;
  files: ResultFile[];
  completedAt?: string;
  resultNote?: string;
  cancelReason?: string;
}

export interface VisitDetail {
  visit: Visit;
  patient: Patient | null;
  tests: TestOrder[];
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
}
