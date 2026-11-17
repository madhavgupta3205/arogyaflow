// Enum values mirrored from server/src/models/enums.ts (PRD §16). Keep in sync.
// Each value maps to a display label and a design-token tone (arogya-ui §2).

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

export const TEST_ORDER_STATUSES = ['ORDERED', 'COMPLETED', 'CANCELLED'] as const;
export type TestOrderStatus = (typeof TEST_ORDER_STATUSES)[number];

export const DOCTOR_STATUSES = ['AVAILABLE', 'BUSY', 'BREAK', 'OFF_DUTY'] as const;
export type DoctorStatus = (typeof DOCTOR_STATUSES)[number];

export const BAND_LABELS: Record<Band, string> = {
  URGENT: 'Urgent',
  PRIORITY: 'Priority',
  ROUTINE: 'Routine',
};

export const LANE_LABELS: Record<Lane, string> = {
  NEW: 'New',
  REVIEW: 'Review',
};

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

export type StatusKind = 'visit' | 'test' | 'doctor';

interface StatusMeta {
  label: string;
  tone: StatusTone;
}

export const VISIT_STATUS_META: Record<VisitStatus, StatusMeta> = {
  WAITING: { label: 'Waiting', tone: 'neutral' },
  CALLED: { label: 'Called', tone: 'attention' },
  IN_CONSULT: { label: 'In consult', tone: 'active' },
  MISSED: { label: 'Missed', tone: 'danger' },
  TESTS_PENDING: { label: 'Tests pending', tone: 'pending' },
  REPORTS_READY: { label: 'Reports ready', tone: 'ready' },
  COMPLETED: { label: 'Completed', tone: 'done' },
};

export const TEST_ORDER_STATUS_META: Record<TestOrderStatus, StatusMeta> = {
  ORDERED: { label: 'Ordered', tone: 'pending' },
  COMPLETED: { label: 'Completed', tone: 'done' },
  CANCELLED: { label: 'Cancelled', tone: 'muted' },
};

export const DOCTOR_STATUS_META: Record<DoctorStatus, StatusMeta> = {
  AVAILABLE: { label: 'Available', tone: 'done' },
  BUSY: { label: 'Busy', tone: 'active' },
  BREAK: { label: 'Break', tone: 'pending' },
  OFF_DUTY: { label: 'Off duty', tone: 'muted' },
};

export type StatusFor<K extends StatusKind> = K extends 'visit'
  ? VisitStatus
  : K extends 'test'
    ? TestOrderStatus
    : DoctorStatus;

export function statusMeta(kind: StatusKind, status: string): StatusMeta | undefined {
  const table: Record<string, StatusMeta> =
    kind === 'visit'
      ? VISIT_STATUS_META
      : kind === 'test'
        ? TEST_ORDER_STATUS_META
        : DOCTOR_STATUS_META;
  return table[status];
}
