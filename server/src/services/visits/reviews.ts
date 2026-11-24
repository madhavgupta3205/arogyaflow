import type { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import { Roster } from '../../models/Roster.js';
import { getSettings } from '../../models/Settings.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { emitEvent, testsChanged } from '../../socket/events.js';
import { MS_PER_MINUTE } from '../queue/types.js';
import type { LeanVisit } from '../queue/queries.js';
import {
  applyTransition,
  audit,
  emitVisitAndQueue,
  loadVisit,
  type SystemCtx,
  type TransitionCtx,
  withFreshToken,
} from './common.js';
import { assertTransition } from './stateMachine.js';

/**
 * T11 (system, after a technician upload or cancel): TESTS_PENDING → REPORTS_READY
 * once no test order is still ORDERED (approved Q15: cancelled orders count as done, E17).
 * Returns the visit, or null if tests are still pending / the visit is not TESTS_PENDING.
 */
export async function markReportsReady(
  visitId: Types.ObjectId | string,
): Promise<LeanVisit | null> {
  const visit = await loadVisit(visitId);
  if (visit.status !== 'TESTS_PENDING') return null;
  if (await TestOrder.exists({ visitId: visit._id, status: 'ORDERED' })) return null;
  const updated = await applyTransition(visit, 'T11').catch(() => null);
  if (!updated) return null;
  emitVisitAndQueue(updated);
  emitEvent(
    testsChanged({
      visitId: updated._id.toString(),
      publicId: updated.publicId,
      doctorId: updated.preferredDoctorId,
    }),
  );
  return updated;
}

/**
 * T12 — staff Check in (§7.3): REPORTS_READY → WAITING in the REVIEW lane with a new
 * review token (E18), `arrivalAt = now`, rejoin state reset (rejoinCount 0), consult
 * times cleared so §7.7 only sees the review consult. Reserved for the preferred doctor for
 * `reviewReservationMinutes` only if they are on today's roster and not OFF_DUTY (E7).
 * TESTS_PENDING → 409 listing pending tests (E16). Past `reviewValidUntil` → T13 is
 * applied and 409 REVIEW_EXPIRED is returned (E15, approved Q14).
 */
export async function checkInReview(
  ctx: TransitionCtx,
  visitId: Types.ObjectId | string,
): Promise<LeanVisit> {
  const s = await getSettings();
  const visit = await loadVisit(visitId);

  if (visit.status === 'TESTS_PENDING') {
    const pending = await TestOrder.find(
      { visitId: visit._id, status: 'ORDERED' },
      { testKey: 1 },
    ).lean();
    throw new HttpError(
      409,
      'TESTS_PENDING',
      `Tests still pending: ${pending.map((p) => p.testKey).join(', ')}`,
    );
  }
  if (
    visit.status === 'REPORTS_READY' &&
    visit.reviewValidUntil &&
    visit.reviewValidUntil.getTime() < ctx.now.getTime()
  ) {
    await expireVisit(visit);
    throw new HttpError(409, 'REVIEW_EXPIRED', 'Review validity has passed; register as follow-up');
  }

  const date = istDate(ctx.now);
  const preferred = visit.preferredDoctorId
    ? await Roster.findOne({ date, doctorId: visit.preferredDoctorId }, { status: 1 }).lean()
    : null;
  const reserve = !!preferred && preferred.status !== 'OFF_DUTY';

  assertTransition(visit, 'T12'); // before a review token is used up
  const updated = await withFreshToken(date, visit.deptCode, 'REVIEW', (reviewToken) =>
    applyTransition(visit, 'T12', {
      set: {
        lane: 'REVIEW',
        reviewToken,
        reviewDate: date,
        arrivalAt: ctx.now,
        // Each waiting episode gets its own rejoin (§7.4 maxRejoins), so a NEW-lane
        // rejoin doesn't use up the review's one.
        rejoinCount: 0,
        ...(reserve
          ? {
              reviewReservedUntil: new Date(
                ctx.now.getTime() + s.reviewReservationMinutes * MS_PER_MINUTE,
              ),
            }
          : {}),
      },
      unset: [
        ...(reserve ? [] : ['reviewReservedUntil']),
        'rejoinPosition',
        'rejoinedAt',
        'doctorId',
        'roomCode',
        'calledAt',
        // The current-consult pair restarts for the review; the first consult stays in
        // `consults` (§7.7, §20.2).
        'consultStartAt',
        'consultEndAt',
      ],
    }),
  );
  await audit(ctx, 'CHECK_IN', visit._id, {
    reviewToken: updated.reviewToken,
    reservedFor: reserve ? visit.preferredDoctorId?.toString() : null,
  });
  emitVisitAndQueue(updated);
  return updated;
}

/** Reason stored on test orders cancelled by T13 (E17 "or validity expires"). */
export const REVIEW_EXPIRED_REASON = 'Review expired';

/**
 * T13 on one visit: COMPLETED / EXPIRED, then its still-ORDERED tests are cancelled
 * (so the Diagnostics worklist drops them and no result can be uploaded). Emits
 * visit:changed + queue:changed, and tests:changed if an order was cancelled.
 */
async function expireVisit(visit: LeanVisit): Promise<LeanVisit> {
  const expired = await applyTransition(visit, 'T13');
  emitVisitAndQueue(expired);
  const cancelled = await TestOrder.updateMany(
    { visitId: expired._id, status: 'ORDERED' },
    { $set: { status: 'CANCELLED', cancelReason: REVIEW_EXPIRED_REASON } },
  );
  if (cancelled.modifiedCount > 0) {
    emitEvent(
      testsChanged({
        visitId: expired._id.toString(),
        publicId: expired.publicId,
        doctorId: expired.preferredDoctorId,
      }),
    );
  }
  return expired;
}

/** T13 (system) — TESTS_PENDING / REPORTS_READY past `reviewValidUntil` → COMPLETED / EXPIRED. */
export async function expireReviews(ctx: SystemCtx): Promise<number> {
  const due = await Visit.find({
    status: { $in: ['TESTS_PENDING', 'REPORTS_READY'] },
    reviewValidUntil: { $lt: ctx.now },
  }).lean<LeanVisit[]>();
  let n = 0;
  for (const v of due) {
    const updated = await expireVisit(v).catch(() => null); // raced: already handled
    if (updated) n++;
  }
  return n;
}
