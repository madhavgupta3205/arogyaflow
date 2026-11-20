// Enum values from PRD §16 (+ §8A.12). Shared by models, zod schemas and tests.

export const DEPT_CODES = ['M', 'O', 'N'] as const;
export type DeptCode = (typeof DEPT_CODES)[number];

export const ROOM_TYPES = [
  'REGISTRATION',
  'WAITING',
  'EMERGENCY',
  'CONSULT',
  'LAB',
  'RADIOLOGY',
] as const;
export const FLOORS = ['Ground', 'First'] as const;

export const ROLES = ['STAFF', 'DOCTOR', 'TECHNICIAN'] as const;
export type Role = (typeof ROLES)[number];

export const DOCTOR_STATUSES = ['AVAILABLE', 'BUSY', 'BREAK', 'OFF_DUTY'] as const;
export type DoctorStatus = (typeof DOCTOR_STATUSES)[number];
export const GENDERS = ['M', 'F', 'O'] as const;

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
export const BANDS = ['URGENT', 'PRIORITY', 'ROUTINE'] as const;
export type Band = (typeof BANDS)[number];
export const VISIT_TAGS = ['FOLLOW_UP', 'REFERRAL', 'REJOINED', 'NURSE_CHECK'] as const;
export const CONFIDENCES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const LLM_STATUSES = ['OK', 'FAILED', 'SKIPPED'] as const;
export const FUSION_STATUSES = ['NOT_APPLICABLE', 'PENDING', 'READY', 'FAILED'] as const;
export type FusionStatus = (typeof FUSION_STATUSES)[number];

export const TEST_CATEGORIES = ['LAB', 'RADIOLOGY'] as const;
export const TEST_ORDER_STATUSES = ['ORDERED', 'COMPLETED', 'CANCELLED'] as const;

export const AUDIT_ACTIONS = [
  'BAND_CHANGED',
  'CALL_SPECIFIC',
  'RED_FLAG_OVERRIDDEN',
  'REDIRECT_EMERGENCY',
  'REJOIN',
  'NOT_HERE',
  'REFERRAL',
  'ROSTER_CHANGED',
  'TEST_CANCELLED',
  'CHECK_IN',
  // §7.5 "write audit entry" for Call next (approved addition, Prompt 2)
  'CALL_NEXT',
  // §8A.12
  'SUMMARY_GENERATED',
  'SUMMARY_COPIED_TO_NOTES',
] as const;

export const SUMMARY_STATUSES = ['GENERATING', 'READY', 'FAILED'] as const;
