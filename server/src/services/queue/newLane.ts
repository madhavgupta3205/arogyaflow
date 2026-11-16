import { applyRejoinInsertion } from './rejoin.js';
import { MS_PER_MINUTE, tokenNumber, type QueueSettings, type QueueVisit } from './types.js';

export interface RankedVisit<V> {
  visit: V;
  waitMinutes: number;
  score: number;
  capped: boolean;
}

/** PRD §7.2 score for one visit. Computed at query time, never stored. */
export function rankVisit<V extends QueueVisit>(
  visit: V,
  now: Date,
  s: QueueSettings,
): RankedVisit<V> {
  const waitMinutes = (now.getTime() - visit.arrivalAt.getTime()) / MS_PER_MINUTE;
  return {
    visit,
    waitMinutes,
    score: s.bandPoints[visit.band] + waitMinutes * s.agingRate,
    capped: waitMinutes >= s.maxWaitMinutes,
  };
}

/** §7.2 steps 2–4: capped first (oldest first), then score desc, then earlier arrival, then lower token. */
export function compareRanked<V extends QueueVisit>(a: RankedVisit<V>, b: RankedVisit<V>): number {
  if (a.capped !== b.capped) return a.capped ? -1 : 1;
  if (!a.capped && a.score !== b.score) return b.score - a.score;
  return (
    a.visit.arrivalAt.getTime() - b.visit.arrivalAt.getTime() ||
    tokenNumber(a.visit.token) - tokenNumber(b.visit.token)
  );
}

/**
 * PRD §7.2 New lane order, including the §7.4 rejoin insertion (step 1, applied after sorting).
 * Input: the dept's WAITING visits in lane NEW. Pure; `now` and settings are passed in.
 */
export function computeNewLaneOrder<V extends QueueVisit>(
  visits: readonly V[],
  now: Date,
  s: QueueSettings,
): RankedVisit<V>[] {
  const ranked = visits.map((v) => rankVisit(v, now, s));
  return applyRejoinInsertion(ranked, compareRanked, (r) => r.visit);
}
