// PRD §8A.4: which previous visits count as "seen" (pure, shared by buildInput and facts).
import type { Lane, VisitOutcome, VisitStatus } from '../../models/enums.js';

/**
 * Outcomes with nothing clinical in them (§8A.4), for a NEW-lane visit. EXPIRED is **not**
 * here: it is a review that expired after a real consult with tests (approved, Prompt 12 Q1).
 */
export const EXCLUDED_OUTCOMES: readonly VisitOutcome[] = ['NO_SHOW', 'NOT_SEEN_DAY_END'];
/** Not seen yet, so no notes, advice or tests can exist (NEW lane only). */
export const NOT_SEEN_STATUSES: readonly VisitStatus[] = [
  'WAITING',
  'CALLED',
  'IN_CONSULT',
  'MISSED',
];

/**
 * The patient was seen by a doctor in this visit. A REVIEW-lane visit always was: it keeps
 * its first consult's notes, tests and fusion whatever its review status, so a review that
 * is waiting, missed or a no-show still counts (approved, review fixes 2026-11-23).
 */
export function wasSeen(v: {
  lane: Lane;
  status: VisitStatus;
  outcome?: VisitOutcome | null;
}): boolean {
  if (v.lane === 'REVIEW') return true;
  if (NOT_SEEN_STATUSES.includes(v.status)) return false;
  return !(v.outcome && EXCLUDED_OUTCOMES.includes(v.outcome));
}
