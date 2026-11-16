import { HttpError } from '../../lib/errors.js';
import type { Lane, VisitOutcome, VisitStatus } from '../../models/enums.js';

/**
 * PRD §6.3 transition table (pure data). T14/T15 are the REVIEW-lane versions of
 * T3 and T8/T9/T10 (T4/T5 apply to both lanes, as in the PRD table). T16 is split
 * into the three day-end cases of §21 E24 (approved Q7).
 */
export interface TransitionDef {
  /** Allowed from-statuses. Empty = creates a new visit (T1, T2). */
  from: readonly VisitStatus[];
  /** Restricts the from-lane, when the PRD row names one. */
  fromLane?: Lane;
  to: VisitStatus;
  outcome?: VisitOutcome;
}

export const TRANSITIONS = {
  T1: { from: [], to: 'WAITING' },
  T2: { from: [], to: 'COMPLETED', outcome: 'EMERGENCY' },
  T3: { from: ['WAITING'], fromLane: 'NEW', to: 'CALLED' },
  T4: { from: ['CALLED'], to: 'IN_CONSULT' },
  T5: { from: ['CALLED'], to: 'MISSED' },
  T6: { from: ['MISSED'], to: 'WAITING' },
  T7: { from: ['MISSED'], to: 'COMPLETED', outcome: 'NO_SHOW' },
  T8: { from: ['IN_CONSULT'], fromLane: 'NEW', to: 'COMPLETED', outcome: 'TREATED' },
  T9: { from: ['IN_CONSULT'], fromLane: 'NEW', to: 'TESTS_PENDING' },
  T10: { from: ['IN_CONSULT'], fromLane: 'NEW', to: 'COMPLETED', outcome: 'REFERRED' },
  T11: { from: ['TESTS_PENDING'], to: 'REPORTS_READY' },
  T12: { from: ['REPORTS_READY'], to: 'WAITING' },
  T13: { from: ['REPORTS_READY', 'TESTS_PENDING'], to: 'COMPLETED', outcome: 'EXPIRED' },
  T14: { from: ['WAITING'], fromLane: 'REVIEW', to: 'CALLED' },
  T15_COMPLETE: { from: ['IN_CONSULT'], fromLane: 'REVIEW', to: 'COMPLETED', outcome: 'TREATED' },
  T15_TESTS: { from: ['IN_CONSULT'], fromLane: 'REVIEW', to: 'TESTS_PENDING' },
  T15_REFER: { from: ['IN_CONSULT'], fromLane: 'REVIEW', to: 'COMPLETED', outcome: 'REFERRED' },
  T16_NEW: {
    from: ['WAITING', 'CALLED'],
    fromLane: 'NEW',
    to: 'COMPLETED',
    outcome: 'NOT_SEEN_DAY_END',
  },
  T16_REVIEW: { from: ['WAITING', 'CALLED'], fromLane: 'REVIEW', to: 'REPORTS_READY' },
  T16_MISSED: { from: ['MISSED'], to: 'COMPLETED', outcome: 'NO_SHOW' },
} as const satisfies Record<string, TransitionDef>;

export type TransitionId = keyof typeof TRANSITIONS;

/** Pure check: may a visit in this status/lane take transition `id`? */
export function canTransition(
  visit: { status: VisitStatus; lane: Lane },
  id: TransitionId,
): boolean {
  const t: TransitionDef = TRANSITIONS[id];
  if (!t.from.includes(visit.status)) return false;
  return !t.fromLane || t.fromLane === visit.lane;
}

/** Throws 409 INVALID_TRANSITION if the visit can't take transition `id`. */
export function assertTransition(
  visit: { status: VisitStatus; lane: Lane },
  id: TransitionId,
): void {
  if (!canTransition(visit, id)) {
    throw new HttpError(
      409,
      'INVALID_TRANSITION',
      `${id} not allowed from ${visit.status} (lane ${visit.lane})`,
    );
  }
}

/** Mongo filter fragment matching the transition's from-state (for conditional updates). */
export function fromFilter(id: TransitionId): { status: { $in: VisitStatus[] }; lane?: Lane } {
  const t: TransitionDef = TRANSITIONS[id];
  return { status: { $in: [...t.from] }, ...(t.fromLane ? { lane: t.fromLane } : {}) };
}

/** `$set` fragment for the transition's to-state. */
export function toSet(id: TransitionId): { status: VisitStatus; outcome?: VisitOutcome } {
  const t: TransitionDef = TRANSITIONS[id];
  return { status: t.to, ...(t.outcome ? { outcome: t.outcome } : {}) };
}

/** Picks the NEW-lane or REVIEW-lane id for a consult action (T8↔T15 etc.). */
export function byLane<A extends TransitionId, B extends TransitionId>(
  lane: Lane,
  newId: A,
  reviewId: B,
): A | B {
  return lane === 'REVIEW' ? reviewId : newId;
}
