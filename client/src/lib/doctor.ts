// §11.3 Doctor View logic (pure): review-lane order, counters, Call next state, which
// right-panel screen to show, phone masking, the chief-complaint prefill and refer targets.
import type { QueueRow, QueueView, RosterRow, Visit } from '@/api/types';
import en from '@/i18n/en.json';
import type { ChipKey, DeptCode, DoctorStatus, Duration, Severity } from './domain';

export interface ReviewRow extends QueueRow {
  /** Reserved to this doctor right now (§7.3), shown as "Yours". */
  yours: boolean;
  /** Reserved to another doctor right now: Call next skips it (Call specific still may). */
  reservedForOther: boolean;
}

/**
 * §7.3 / E8 (same rule as the server's `isReviewCallableBy`): a reservation holds only while
 * it hasn't ended AND the preferred doctor is on today's roster and not OFF_DUTY (BREAK keeps
 * it). `rosterStatus` maps doctorId → today's roster status (missing = not rostered).
 */
export function reservationHolds(
  r: Pick<QueueRow, 'preferredDoctorId' | 'reviewReservedUntil'>,
  now: Date,
  rosterStatus: ReadonlyMap<string, DoctorStatus>,
): boolean {
  if (!r.preferredDoctorId || r.reviewReservedUntil === null) return false;
  if (new Date(r.reviewReservedUntil) <= now) return false;
  const status = rosterStatus.get(r.preferredDoctorId);
  return status !== undefined && status !== 'OFF_DUTY';
}

/** doctorId → today's roster status, for `orderReviewLane`. */
export function rosterStatusMap(
  roster: readonly Pick<RosterRow, 'doctorId' | 'status'>[] | undefined,
): Map<string, DoctorStatus> {
  return new Map((roster ?? []).map((r) => [r.doctorId, r.status]));
}

/**
 * §11.3 "reserved-to-me first, marked Yours": rows reserved to me keep their server
 * order (oldest check-in first, §7.3) and go to the top; the rest follow in server order.
 * A reservation that no longer holds (§7.3/E8) is neither Yours nor reserved for another.
 */
export function orderReviewLane(
  rows: readonly QueueRow[],
  myDoctorId: string | null,
  now: Date,
  rosterStatus: ReadonlyMap<string, DoctorStatus>,
): ReviewRow[] {
  const tagged = rows.map((r) => {
    const reserved = reservationHolds(r, now, rosterStatus);
    const mine = reserved && myDoctorId !== null && r.preferredDoctorId === myDoctorId;
    return { ...r, yours: mine, reservedForOther: reserved && !mine };
  });
  return [...tagged.filter((r) => r.yours), ...tagged.filter((r) => !r.yours)];
}

export interface DoctorCounters {
  newWaiting: number | null;
  urgentWaiting: number | null;
  reviewWaiting: number | null;
  seenToday: number | null;
}

/** §11.3 top-bar counters. Null while the data isn't loaded. */
export function doctorCounters(
  queue: QueueView | undefined,
  me: RosterRow | null | undefined,
): DoctorCounters {
  return {
    newWaiting: queue ? queue.counters.newWaiting : null,
    urgentWaiting: queue ? queue.newLane.filter((r) => r.band === 'URGENT').length : null,
    reviewWaiting: queue ? queue.counters.reviewWaiting : null,
    seenToday: me ? me.seenToday : null,
  };
}

export type CallNextBlock = 'activePatient' | 'onBreak' | 'offDuty' | 'notRostered';

/** §11.3: Call next is disabled while the doctor has an active patient or isn't available. */
export function callNextBlock(me: RosterRow | null | undefined): CallNextBlock | null {
  if (!me) return 'notRostered';
  if (me.currentVisitId || me.status === 'BUSY') return 'activePatient';
  if (me.status === 'BREAK') return 'onBreak';
  if (me.status === 'OFF_DUTY') return 'offDuty';
  return null;
}

export type ActiveMode = 'empty' | 'called' | 'consult' | 'review';

/** Which right-panel screen a visit needs (§11.3). */
export function activeMode(visit: Pick<Visit, 'status' | 'lane'> | null | undefined): ActiveMode {
  if (!visit) return 'empty';
  if (visit.status === 'CALLED') return 'called';
  if (visit.status === 'IN_CONSULT') return visit.lane === 'REVIEW' ? 'review' : 'consult';
  return 'empty';
}

/** §11.3 "phone (masked last 4 shown)": every digit but the last 4 becomes •. */
export function maskPhone(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length <= 4) return digits;
  return '•'.repeat(digits.length - 4) + digits.slice(-4);
}

/**
 * §11.3 "Chief complaint (prefilled from summary)" (approved): the triage LLM summary when
 * there is one; otherwise symptoms · duration · severity, then the staff's free text.
 */
export function chiefComplaintPrefill(triage: {
  summaryEn?: string | undefined;
  symptoms: readonly ChipKey[];
  duration: Duration;
  severity: Severity;
  freeText?: string | undefined;
}): string {
  const summary = triage.summaryEn?.trim();
  if (summary) return summary;
  const chips = triage.symptoms.filter((k) => k !== 'OTHER').map((k) => en.chips[k]);
  const head = [
    chips.join(', '),
    en.domain.duration[triage.duration],
    en.domain.severity[triage.severity],
  ]
    .filter(Boolean)
    .join(' · ');
  const free = triage.freeText?.trim();
  return [head, free].filter(Boolean).join('\n');
}

export type BandNote =
  { kind: 'asSuggested' } | { kind: 'changedByStaff'; reason: string | null } | { kind: 'changed' };

/**
 * §11.3 triage card band line. "Changed by staff" (and its reason) only when the triage
 * record says staff changed it at registration (`changedByStaff`); any other difference
 * from the suggestion (e.g. a later Change band) gets neutral wording, "Band now …".
 */
export function triageBandNote(
  triage: Pick<Visit['triage'], 'changedByStaff' | 'changeReason' | 'suggestedBand'>,
  band: Visit['band'],
): BandNote {
  if (triage.changedByStaff) {
    return { kind: 'changedByStaff', reason: triage.changeReason?.trim() || null };
  }
  return triage.suggestedBand === band ? { kind: 'asSuggested' } : { kind: 'changed' };
}

/** §7.6: the target department must differ from the current one. */
export function referTargets(current: DeptCode, all: readonly DeptCode[]): DeptCode[] {
  return all.filter((d) => d !== current);
}

/** §9.1 result files are images (preview inline) or PDFs (open only). */
export function isImage(mimeType: string): boolean {
  return mimeType === 'image/png' || mimeType === 'image/jpeg';
}

/** Path of an authenticated result file (§9.5 route). */
export function resultFilePath(visitId: string, orderId: string, stored: string): string {
  return `/files/${encodeURIComponent(visitId)}/${encodeURIComponent(orderId)}/${encodeURIComponent(stored)}`;
}

/** The token a visit is called by: the review token in the REVIEW lane. */
export function visitToken(v: Pick<Visit, 'lane' | 'token' | 'reviewToken'>): string {
  return (v.lane === 'REVIEW' ? (v.reviewToken ?? v.token) : v.token) ?? '';
}
