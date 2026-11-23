// Pure helpers for the §8A case history card (Prompt 12: the structured part only).
// Text comes back as i18n keys + params so the card stays a thin view and this is testable.
import type {
  CaseCounts,
  CaseFacts,
  CaseHistoryResponse,
  CaseNotRecorded,
  CaseOpenItem,
  CaseTimelineEntry,
} from '@/api/types';
import { formatDate } from './format';

/** `olderOnly`: previous visits exist, but all are past `summaryLookbackDays` (E30, E35). */
export type CaseHistoryState = 'loading' | 'error' | 'firstVisit' | 'olderOnly' | 'ready';

export function caseHistoryState(q: {
  data?: CaseHistoryResponse | undefined;
  isError: boolean;
}): CaseHistoryState {
  if (q.data) {
    if (q.data.firstVisit || !q.data.facts) return 'firstVisit';
    return q.data.facts.counts.visits === 0 ? 'olderOnly' : 'ready';
  }
  return q.isError ? 'error' : 'loading';
}

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'Asia/Kolkata' });
const noonIst = (ymd: string) => new Date(`${ymd}T12:00:00+05:30`);

/** "18 Nov 2026" for an IST `YYYY-MM-DD`. */
export function formatDay(ymd: string): string {
  return formatDate(noonIst(ymd));
}

/** "Oct 2026", "Mar–Oct 2026" or "Dec 2025–Oct 2026". */
export function monthRange(first: string, last: string): string {
  if (!first || !last) return '';
  const [fy, fm] = first.split('-');
  const [ly, lm] = last.split('-');
  const f = MONTH.format(noonIst(first));
  const l = MONTH.format(noonIst(last));
  if (fy === ly) return fm === lm ? `${l} ${ly}` : `${f}–${l} ${ly}`;
  return `${f} ${fy}–${l} ${ly}`;
}

/** "4 previous visits (Mar–Oct 2026) · Neurology ×2 · Medicine ×2". */
export function countsLine(c: CaseCounts, deptName: (code: string) => string): string {
  const visits = c.visits === 1 ? '1 previous visit' : `${c.visits} previous visits`;
  const range = monthRange(c.firstDate, c.lastDate);
  return [
    range ? `${visits} (${range})` : visits,
    ...c.byDept.map((d) => `${deptName(d.dept)} ×${d.count}`),
  ].join(' · ');
}

export interface Text {
  key: string;
  params?: Record<string, string | number>;
}

/** One open item as an i18n key (`doctor.caseHistory.open.*`) + params. */
export function openItemText(item: CaseOpenItem, deptName: (code: string) => string): Text {
  const date = formatDay(item.date);
  switch (item.kind) {
    case 'TEST_PENDING':
      return { key: 'doctor.caseHistory.open.testPending', params: { test: item.testName, date } };
    case 'REVIEW_EXPIRED':
      return { key: 'doctor.caseHistory.open.reviewExpired', params: { date } };
    case 'REFERRAL_NOT_COMPLETED':
      return {
        key: 'doctor.caseHistory.open.referral',
        params: { dept: deptName(item.targetDept), date },
      };
    case 'RED_FLAG':
      return {
        key: item.redirected
          ? 'doctor.caseHistory.open.redirected'
          : 'doctor.caseHistory.open.redFlag',
        params: { date },
      };
  }
}

/** "Not recorded" parts, one per field (§8A.7). */
export function notRecordedText(n: CaseNotRecorded): Text {
  return n.field === 'resultNote'
    ? { key: 'doctor.caseHistory.notRecorded.resultNote', params: { test: n.testName ?? '' } }
    : { key: `doctor.caseHistory.notRecorded.${n.field}` };
}

/** Timeline grouped by referral chain (E34): consecutive entries with the same `chain`. */
export function timelineGroups(timeline: readonly CaseTimelineEntry[]): CaseTimelineEntry[][] {
  const groups: CaseTimelineEntry[][] = [];
  for (const e of timeline) {
    const last = groups[groups.length - 1];
    if (last && last[0]!.chain === e.chain) last.push(e);
    else groups.push([e]);
  }
  return groups;
}

/** Every visit a chip on the card points at (each must exist in History: AC29). */
export function citedVisitIds(f: CaseFacts): string[] {
  const ids = [
    ...f.timeline.map((e) => e.visitId),
    ...f.tests.map((t) => t.visitId),
    ...f.openItems.map((i) => i.visitId),
    ...f.notRecorded.map((n) => n.visitId),
  ];
  return [...new Set(ids)];
}
