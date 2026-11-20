// Enum values mirrored from server/src/models/enums.ts (PRD §16). Keep in sync.
// Each value maps to a display label and a design-token tone (arogya-ui §2).
// Labels come from the i18n file (staff screens are English only, §14.1).
import en from '@/i18n/en.json';

export const BANDS = ['URGENT', 'PRIORITY', 'ROUTINE'] as const;
export type Band = (typeof BANDS)[number];

export const LANES = ['NEW', 'REVIEW'] as const;
export type Lane = (typeof LANES)[number];

export const VISIT_STATUSES = [
  'WAITING',
  'CALLED',
  'IN_CONSULT',
  'MISSED',
  'TESTS_PENDING',
  'REPORTS_READY',
  'COMPLETED',
] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export const VISIT_OUTCOMES = [
  'TREATED',
  'REFERRED',
  'EMERGENCY',
  'NO_SHOW',
  'EXPIRED',
  'NOT_SEEN_DAY_END',
] as const;
export type VisitOutcome = (typeof VISIT_OUTCOMES)[number];

export const TEST_ORDER_STATUSES = ['ORDERED', 'COMPLETED', 'CANCELLED'] as const;
export type TestOrderStatus = (typeof TEST_ORDER_STATUSES)[number];

export const DOCTOR_STATUSES = ['AVAILABLE', 'BUSY', 'BREAK', 'OFF_DUTY'] as const;
export type DoctorStatus = (typeof DOCTOR_STATUSES)[number];

export const FUSION_STATUSES = ['NOT_APPLICABLE', 'PENDING', 'READY', 'FAILED'] as const;
export type FusionStatus = (typeof FUSION_STATUSES)[number];

export const BAND_LABELS: Record<Band, string> = en.domain.band;

export const LANE_LABELS: Record<Lane, string> = en.domain.lane;

/** Status chip tones; each has bg/fg/border/dot tokens in index.css. */
export const STATUS_TONES = [
  'neutral',
  'attention',
  'active',
  'danger',
  'pending',
  'ready',
  'done',
  'muted',
] as const;
export type StatusTone = (typeof STATUS_TONES)[number];

export type StatusKind = 'visit' | 'test' | 'doctor' | 'fusion';

interface StatusMeta {
  label: string;
  tone: StatusTone;
}

export const VISIT_STATUS_META: Record<VisitStatus, StatusMeta> = {
  WAITING: { label: en.domain.visitStatus.WAITING, tone: 'neutral' },
  CALLED: { label: en.domain.visitStatus.CALLED, tone: 'attention' },
  IN_CONSULT: { label: en.domain.visitStatus.IN_CONSULT, tone: 'active' },
  MISSED: { label: en.domain.visitStatus.MISSED, tone: 'danger' },
  TESTS_PENDING: { label: en.domain.visitStatus.TESTS_PENDING, tone: 'pending' },
  REPORTS_READY: { label: en.domain.visitStatus.REPORTS_READY, tone: 'ready' },
  COMPLETED: { label: en.domain.visitStatus.COMPLETED, tone: 'done' },
};

export const TEST_ORDER_STATUS_META: Record<TestOrderStatus, StatusMeta> = {
  ORDERED: { label: en.domain.testStatus.ORDERED, tone: 'pending' },
  COMPLETED: { label: en.domain.testStatus.COMPLETED, tone: 'done' },
  CANCELLED: { label: en.domain.testStatus.CANCELLED, tone: 'muted' },
};

export const DOCTOR_STATUS_META: Record<DoctorStatus, StatusMeta> = {
  AVAILABLE: { label: en.domain.doctorStatus.AVAILABLE, tone: 'done' },
  BUSY: { label: en.domain.doctorStatus.BUSY, tone: 'active' },
  BREAK: { label: en.domain.doctorStatus.BREAK, tone: 'pending' },
  OFF_DUTY: { label: en.domain.doctorStatus.OFF_DUTY, tone: 'muted' },
};

// §10.4 fusionStatus (Prompt 10), for the §11.4 chip "Fusion ready" / "Fusion failed".
export const FUSION_STATUS_META: Record<FusionStatus, StatusMeta> = {
  NOT_APPLICABLE: { label: en.domain.fusionStatus.NOT_APPLICABLE, tone: 'muted' },
  PENDING: { label: en.domain.fusionStatus.PENDING, tone: 'pending' },
  READY: { label: en.domain.fusionStatus.READY, tone: 'done' },
  FAILED: { label: en.domain.fusionStatus.FAILED, tone: 'danger' },
};

export type StatusFor<K extends StatusKind> = K extends 'visit'
  ? VisitStatus
  : K extends 'test'
    ? TestOrderStatus
    : K extends 'fusion'
      ? FusionStatus
      : DoctorStatus;

const STATUS_TABLES: Record<StatusKind, Record<string, StatusMeta>> = {
  visit: VISIT_STATUS_META,
  test: TEST_ORDER_STATUS_META,
  doctor: DOCTOR_STATUS_META,
  fusion: FUSION_STATUS_META,
};

export function statusMeta(kind: StatusKind, status: string): StatusMeta | undefined {
  return STATUS_TABLES[kind][status];
}

// ---- Prompt 5b: Staff Desk mirrors (sync-tested against the server sources) ----

export const DEPT_CODES = ['M', 'O', 'N'] as const;
export type DeptCode = (typeof DEPT_CODES)[number];

export const GENDERS = ['M', 'F', 'O'] as const;
export type Gender = (typeof GENDERS)[number];

export const ROLES = ['STAFF', 'DOCTOR', 'TECHNICIAN'] as const;
export type Role = (typeof ROLES)[number];

export const VISIT_TAGS = ['FOLLOW_UP', 'REFERRAL', 'REJOINED', 'NURSE_CHECK'] as const;
export type VisitTag = (typeof VISIT_TAGS)[number];
/** Display tags on queue rows: the stored tags plus the computed "Capped" (§7.2). */
export type RowTag = VisitTag | 'CAPPED';

export const CONFIDENCES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const LLM_STATUSES = ['OK', 'FAILED', 'SKIPPED'] as const;
export type LlmStatus = (typeof LLM_STATUSES)[number];

/** §8.2 values (en dash, as the server stores them). */
export const DURATIONS = ['<1 day', '1–3 days', '4–7 days', '>1 week'] as const;
export type Duration = (typeof DURATIONS)[number];
export const SEVERITIES = ['Mild', 'Moderate', 'Severe'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** §8.3 chip keys in display order; labels (en + hi) live in the i18n files. */
export const CHIP_KEYS = [
  'FEVER',
  'COUGH',
  'COLD_SORE_THROAT',
  'CHEST_PAIN',
  'BREATHLESSNESS',
  'HEADACHE',
  'DIZZINESS',
  'FAINTING',
  'SEIZURE',
  'WEAKNESS_ONE_SIDE',
  'SLURRED_SPEECH',
  'NUMBNESS',
  'STOMACH_PAIN',
  'VOMITING',
  'DIARRHOEA',
  'INJURY_FALL',
  'HEAD_INJURY',
  'JOINT_PAIN',
  'BACK_PAIN',
  'SWELLING',
  'SUSPECTED_FRACTURE',
  'BLEEDING',
  'BURN',
  'SKIN_RASH',
  'URINARY',
  'PREGNANCY',
  'POISONING',
  'ANIMAL_BITE',
  'SELF_HARM',
  'OTHER',
] as const;
export type ChipKey = (typeof CHIP_KEYS)[number];

/** §8.5 red-flag keys (labels in the i18n files). */
export const RED_FLAG_KEYS = [
  'CARDIAC',
  'RESPIRATORY',
  'STROKE',
  'UNCONSCIOUS',
  'ACTIVE_SEIZURE',
  'SEVERE_BLEEDING',
  'SEVERE_BURN',
  'PREGNANCY_DANGER',
  'POISONING',
  'BITE',
  'HEAD_INJURY_SEVERE',
  'SELF_HARM',
] as const;
export type RedFlagKey = (typeof RED_FLAG_KEYS)[number];

/** §8.9 band-change reasons ("Other" needs text). */
export const CHANGE_REASONS = ['OBSERVED', 'CLARIFIED', 'CLINICAL', 'OTHER'] as const;
export type ChangeReason = (typeof CHANGE_REASONS)[number];
