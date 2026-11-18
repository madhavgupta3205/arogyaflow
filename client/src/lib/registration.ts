// §8.2 / §11.2a Register form logic (pure; tested).
import {
  CHIP_KEYS,
  DEPT_CODES,
  DURATIONS,
  GENDERS,
  SEVERITIES,
  type ChipKey,
  type DeptCode,
  type Duration,
  type Gender,
  type Severity,
} from './domain';

export interface RegisterFormValues {
  phone: string;
  name: string;
  age: string;
  gender: Gender | '';
  dept: DeptCode | '';
  chips: ChipKey[];
  freeText: string;
  duration: Duration | '';
  severity: Severity | '';
  followUp: boolean;
}

export const EMPTY_FORM: RegisterFormValues = {
  phone: '',
  name: '',
  age: '',
  gender: '',
  dept: '',
  chips: [],
  freeText: '',
  duration: '',
  severity: '',
  followUp: false,
};

export const FREE_TEXT_MAX = 500;

export type FieldError =
  | 'phoneInvalid'
  | 'nameRequired'
  | 'ageInvalid'
  | 'genderRequired'
  | 'deptRequired'
  | 'symptomsRequired'
  | 'durationRequired'
  | 'severityRequired';

export type FormErrors = Partial<Record<keyof RegisterFormValues, FieldError>>;

/** Strips spaces and dashes; the server does the same (phoneSchema). */
export function normalisePhone(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

export function isValidPhone(raw: string): boolean {
  return /^\d{10}$/.test(normalisePhone(raw));
}

export function parseAge(raw: string): number | null {
  if (!/^\d{1,3}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n >= 0 && n <= 120 ? n : null;
}

export function validateRegisterForm(v: RegisterFormValues): FormErrors {
  const e: FormErrors = {};
  if (!isValidPhone(v.phone)) e.phone = 'phoneInvalid';
  if (!v.name.trim()) e.name = 'nameRequired';
  if (parseAge(v.age) === null) e.age = 'ageInvalid';
  if (!(GENDERS as readonly string[]).includes(v.gender)) e.gender = 'genderRequired';
  if (!(DEPT_CODES as readonly string[]).includes(v.dept)) e.dept = 'deptRequired';
  if (v.chips.length === 0 && !v.freeText.trim()) e.chips = 'symptomsRequired';
  if (!(DURATIONS as readonly string[]).includes(v.duration)) e.duration = 'durationRequired';
  if (!(SEVERITIES as readonly string[]).includes(v.severity)) e.severity = 'severityRequired';
  return e;
}

export interface TriageInputBody {
  age: number;
  chips: ChipKey[];
  freeText?: string;
  duration: Duration;
  severity: Severity;
}

/** §8.2 → POST /triage/preview body. Call only on a valid form. Chips keep §8.3 order. */
export function toTriageInput(v: RegisterFormValues): TriageInputBody {
  const text = v.freeText.trim().slice(0, FREE_TEXT_MAX);
  return {
    age: parseAge(v.age) ?? 0,
    chips: CHIP_KEYS.filter((k) => v.chips.includes(k)),
    ...(text ? { freeText: text } : {}),
    duration: v.duration as Duration,
    severity: v.severity as Severity,
  };
}

/** Identity of the triage inputs: a result is stale once this changes. */
export function triageKey(v: RegisterFormValues): string {
  return JSON.stringify([
    v.age.trim(),
    CHIP_KEYS.filter((k) => v.chips.includes(k)),
    v.freeText.trim(),
    v.duration,
    v.severity,
  ]);
}

export interface LookupVisit {
  _id: string;
  deptCode: DeptCode;
  status: string;
  lane: 'NEW' | 'REVIEW';
  token?: string;
  reviewToken?: string;
  date: string;
  arrivalAt: string;
  outcome?: string;
}

/**
 * §8.2 follow-up auto-tick: a COMPLETED visit in the same dept in the lookup window.
 * Same name guard as findDuplicate: another name on the same phone is a family member,
 * whose visits say nothing about this patient.
 */
export function shouldAutoFollowUp(
  lookup: { patient?: { name: string }; recentVisits: readonly LookupVisit[] } | undefined,
  dept: DeptCode | '',
  name: string,
): boolean {
  if (!lookup?.patient || !dept) return false;
  if (name.trim() && !sameName(name, lookup.patient.name)) return false;
  return lookup.recentVisits.some((v) => v.deptCode === dept && v.status === 'COMPLETED');
}

/** Normalised name for "same patient" checks (the server matches case-insensitively). */
export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * §11.2a / E1: the active visit today in the selected dept that blocks registration.
 * Only when the form's name still matches the looked-up patient: another name on the
 * same phone is a different person (the server's phone + name rule).
 */
export function findDuplicate(
  lookup: { patient?: { name: string }; activeVisitsToday: readonly LookupVisit[] } | undefined,
  dept: DeptCode | '',
  name: string,
): LookupVisit | null {
  if (!lookup?.patient || !dept) return null;
  if (name.trim() && !sameName(name, lookup.patient.name)) return null;
  return lookup.activeVisitsToday.find((v) => v.deptCode === dept) ?? null;
}

export function visitToken(v: {
  lane: string;
  token?: string | null;
  reviewToken?: string | null;
}) {
  return (v.lane === 'REVIEW' ? (v.reviewToken ?? v.token) : v.token) ?? '–';
}

/** §11.2c Check-in search: a 10-digit phone or a token such as M-043 / NR-2. */
export function isSearchQuery(raw: string): boolean {
  const s = raw.trim();
  return /^\d{10}$/.test(normalisePhone(s)) || /^[MON]R?-\d{1,3}$/i.test(s);
}
