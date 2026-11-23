// §11.2g Audit page helpers (pure): URL filters ↔ API query, readable detail lines,
// page ranges.
import type { AuditAction, AuditItem } from '@/api/types';
import en from '@/i18n/en.json';
import { BAND_LABELS, DEPT_CODES, type Band, type DeptCode } from './domain';

export const AUDIT_PAGE_SIZE = 50;

/** The actions v0.1 writes, in the order the filter lists them. */
export const AUDIT_FILTER_ACTIONS: AuditAction[] = [
  'CALL_NEXT',
  'CALL_SPECIFIC',
  'BAND_CHANGED',
  'RED_FLAG_OVERRIDDEN',
  'REDIRECT_EMERGENCY',
  'NOT_HERE',
  'REJOIN',
  'REFERRAL',
  'CHECK_IN',
  'TEST_CANCELLED',
  'ROSTER_CHANGED',
];

export interface AuditQuery {
  /** IST dates, YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
  action: AuditAction | null;
  dept: DeptCode | null;
  page: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Filters from the URL (?from&to&action&dept&page); bad values fall back to defaults. */
export function parseAuditParams(p: URLSearchParams, today: string): AuditQuery {
  const date = (k: string) => {
    const v = p.get(k);
    return v && DATE.test(v) ? v : today;
  };
  let from = date('from');
  let to = date('to');
  if (from > to) [from, to] = [to, from];
  const action = p.get('action');
  const dept = p.get('dept');
  const page = Number(p.get('page'));
  return {
    from,
    to,
    action: AUDIT_FILTER_ACTIONS.includes(action as AuditAction) ? (action as AuditAction) : null,
    dept: (DEPT_CODES as readonly string[]).includes(dept ?? '') ? (dept as DeptCode) : null,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/** IST midnight of a YYYY-MM-DD date as an ISO instant. */
export function istStartOfDay(date: string): string {
  return new Date(`${date}T00:00:00+05:30`).toISOString();
}

/** The API query string: whole IST days from `from` 00:00 to the end of `to`. */
export function auditSearch(q: AuditQuery, limit = AUDIT_PAGE_SIZE): string {
  const end = new Date(new Date(`${q.to}T00:00:00+05:30`).getTime() + 86_400_000 - 1);
  const s = new URLSearchParams({
    from: istStartOfDay(q.from),
    to: end.toISOString(),
    page: String(q.page),
    limit: String(limit),
  });
  if (q.action) s.set('action', q.action);
  if (q.dept) s.set('dept', q.dept);
  return s.toString();
}

/** "1–50 of 312"; null for an empty result. */
export function pageRange(page: number, limit: number, total: number) {
  if (total === 0) return null;
  const first = (page - 1) * limit + 1;
  return { first: Math.min(first, total), last: Math.min(page * limit, total), total };
}

export function pageCount(limit: number, total: number): number {
  return Math.max(1, Math.ceil(total / limit));
}

export interface DetailLine {
  /** Key under staff.audit.detail */
  key: string;
  vars: Record<string, string | number>;
}

const band = (b: unknown) => BAND_LABELS[b as Band] ?? String(b ?? '');
const status = (s: unknown) =>
  en.domain.doctorStatus[s as keyof typeof en.domain.doctorStatus] ?? String(s ?? '');
const dept = (d: unknown) => en.domain.dept[d as DeptCode] ?? String(d ?? '');
const flags = (v: unknown) =>
  (Array.isArray(v) ? v : [])
    .map((k) => en.redFlag.keys[k as keyof typeof en.redFlag.keys] ?? String(k))
    .join('; ');

/**
 * The "what happened" line for one entry (the reason has its own column).
 * `testName` maps a test key to its catalogue name.
 */
export function auditDetail(
  item: Pick<AuditItem, 'action' | 'details'>,
  testName: (key: string) => string = (k) => k,
): DetailLine | null {
  const d = item.details;
  switch (item.action) {
    case 'CALL_NEXT':
    case 'CALL_SPECIFIC': {
      if (typeof d.waitMinutes !== 'number') return null;
      return {
        key: d.lane === 'REVIEW' ? 'callReview' : 'call',
        vars: { minutes: Math.round(d.waitMinutes), band: band(d.band) },
      };
    }
    case 'BAND_CHANGED':
      return { key: 'band', vars: { from: band(d.from), to: band(d.to) } };
    case 'RED_FLAG_OVERRIDDEN':
      return { key: 'keptInOpd', vars: { flags: flags(d.redFlags), band: band(d.band) } };
    case 'REDIRECT_EMERGENCY':
      return { key: 'emergency', vars: { flags: flags(d.redFlags) } };
    case 'NOT_HERE':
      return { key: d.secondMiss ? 'notHereSecond' : 'notHere', vars: {} };
    case 'REJOIN':
      return { key: 'rejoin', vars: { n: Number(d.rejoinPosition ?? 0) } };
    case 'REFERRAL':
      return { key: 'referral', vars: { dept: dept(d.targetDept), band: band(d.band) } };
    case 'CHECK_IN':
      return { key: 'checkIn', vars: { token: String(d.reviewToken ?? '') } };
    case 'TEST_CANCELLED':
      return { key: 'testCancelled', vars: { test: testName(String(d.testKey ?? '')) } };
    case 'ROSTER_CHANGED': {
      const from = (d.from ?? {}) as { status?: string; roomCode?: string };
      const to = (d.to ?? {}) as { status?: string; roomCode?: string };
      if (to.status !== undefined && to.status !== from.status) {
        return { key: 'rosterStatus', vars: { from: status(from.status), to: status(to.status) } };
      }
      if (to.roomCode !== undefined) {
        return { key: 'rosterRoom', vars: { from: from.roomCode ?? '', to: to.roomCode } };
      }
      return null;
    }
    default:
      return null;
  }
}
