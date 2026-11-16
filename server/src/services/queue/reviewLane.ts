import type { DoctorStatus } from '../../models/enums.js';
import { applyRejoinInsertion } from './rejoin.js';
import { tokenNumber, type QueueVisit } from './types.js';

/** §7.3: oldest check-in (`arrivalAt`) first; tie → lower review token. */
export function compareReview(a: QueueVisit, b: QueueVisit): number {
  return (
    a.arrivalAt.getTime() - b.arrivalAt.getTime() ||
    tokenNumber(a.reviewToken) - tokenNumber(b.reviewToken)
  );
}

/** Review lane order (§7.3) with the same rejoin insertion as the New lane (§7.4, approved Q2). */
export function computeReviewLaneOrder<V extends QueueVisit>(visits: readonly V[]): V[] {
  return applyRejoinInsertion(visits, compareReview, (v) => v);
}

/**
 * §7.3: may `doctorId` call this review now?
 * Open to every doctor of the dept when there is no reservation, it has ended,
 * or the preferred doctor is not on today's roster / is OFF_DUTY (checked at
 * query time, so going off duty releases reservations immediately, E8).
 * BREAK keeps the reservation. `preferredStatus` = the preferred doctor's roster
 * status today (undefined = not rostered).
 */
export function isReviewCallableBy(
  visit: QueueVisit,
  doctorId: string,
  now: Date,
  preferredStatus: DoctorStatus | undefined,
): boolean {
  const preferred = visit.preferredDoctorId?.toString();
  if (!preferred || preferred === doctorId) return true;
  if (!visit.reviewReservedUntil || visit.reviewReservedUntil.getTime() <= now.getTime())
    return true;
  return preferredStatus === undefined || preferredStatus === 'OFF_DUTY';
}

/** Reviews this doctor may call, in lane order (§7.5 "callable reviews"). */
export function callableReviews<V extends QueueVisit>(
  visits: readonly V[],
  doctorId: string,
  now: Date,
  rosterStatus: ReadonlyMap<string, DoctorStatus>,
): V[] {
  return computeReviewLaneOrder(visits).filter((v) =>
    isReviewCallableBy(
      v,
      doctorId,
      now,
      v.preferredDoctorId ? rosterStatus.get(v.preferredDoctorId.toString()) : undefined,
    ),
  );
}
