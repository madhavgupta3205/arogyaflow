import type { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import { Doctor } from '../../models/Doctor.js';
import { Room } from '../../models/Room.js';
import { Roster } from '../../models/Roster.js';
import { getSettings } from '../../models/Settings.js';
import { Visit } from '../../models/Visit.js';
import { emitEvent, rosterChanged, visitCalled } from '../../socket/events.js';
import { chooseNext } from '../queue/chooseNext.js';
import { claimWaitingVisit, decrementRejoinSlots } from '../queue/claim.js';
import { computeNewLaneOrder } from '../queue/newLane.js';
import { loadNewLane, loadReviewLane, rosterStatuses, type LeanVisit } from '../queue/queries.js';
import { callableReviews } from '../queue/reviewLane.js';
import { toQueueSettings } from '../queue/types.js';
import {
  applyTransition,
  assertOwnPatient,
  audit,
  emitVisitAndQueue,
  loadVisit,
  oid,
  requireDoctor,
  type TransitionCtx,
} from './common.js';
import { assertTransition, byLane } from './stateMachine.js';

export const CALL_SPECIFIC_MIN_REASON = 5; // §7.5 "free text, min 5 chars"

export type CallResult =
  { called: LeanVisit; lane: 'NEW' | 'REVIEW' } | { called: null; message: 'No patients waiting' };

type RosterRow = { _id: Types.ObjectId; roomCode: string; newSinceReview: number };

/**
 * §7.5 preconditions + doctor lock. Atomically flips the doctor's roster row
 * AVAILABLE → BUSY, so a double-click or two tabs can't call two patients.
 */
async function lockDoctor(doctorId: Types.ObjectId, now: Date): Promise<RosterRow> {
  const date = istDate(now);
  // E3: already has a patient called or in consult.
  if (await Visit.exists({ doctorId, status: { $in: ['CALLED', 'IN_CONSULT'] } })) {
    throw new HttpError(409, 'DOCTOR_HAS_ACTIVE_PATIENT', 'Finish the current patient first');
  }
  const row = await Roster.findOneAndUpdate(
    { date, doctorId, status: 'AVAILABLE' },
    { $set: { status: 'BUSY' } },
    { returnDocument: 'after' },
  ).lean();
  if (row) return row;
  const existing = await Roster.findOne({ date, doctorId }).lean();
  if (!existing) throw new HttpError(409, 'NOT_ON_ROSTER', 'Doctor is not on today’s roster');
  // E9 (BREAK), OFF_DUTY, or BUSY from a concurrent call.
  throw new HttpError(409, 'DOCTOR_NOT_AVAILABLE', `Doctor is ${existing.status}`);
}

async function unlockDoctor(rosterId: Types.ObjectId): Promise<void> {
  await Roster.updateOne({ _id: rosterId, status: 'BUSY' }, { $set: { status: 'AVAILABLE' } });
}

async function roomName(code: string): Promise<string> {
  const room = await Room.findOne({ code }, { name: 1 }).lean();
  return room?.name ?? code;
}

/** Side effects shared by Call next and Call specific once a visit is claimed (T3/T14). */
async function afterClaim(claimed: LeanVisit): Promise<void> {
  await decrementRejoinSlots(claimed.deptCode, claimed.lane);
  const token = (claimed.lane === 'REVIEW' ? claimed.reviewToken : claimed.token) ?? '';
  emitEvent(
    visitCalled({
      publicId: claimed.publicId,
      token,
      roomCode: claimed.roomCode ?? '',
      roomName: await roomName(claimed.roomCode ?? ''),
      dept: claimed.deptCode,
      lane: claimed.lane,
    }),
  );
  emitVisitAndQueue(claimed);
  emitEvent(rosterChanged(claimed.deptCode));
}

/**
 * T3 / T14 — PRD §7.5 Call next. Chooses with the 3:1 interleave, then claims
 * atomically; if another doctor wins the claim (E4), re-queries and tries the
 * next candidate. Every lost claim removes one WAITING visit, so the loop ends.
 */
/**
 * §20.2: the call audit records the band and the wait (arrival → called, minutes), so
 * the fairness stats keep the NEW-lane wait of a visit that is later reviewed (T12
 * unsets calledAt) and the first wait of a rejoined one.
 */
export function callDetails(claimed: LeanVisit): { band: string; waitMinutes: number } {
  const calledAt = claimed.calledAt ?? claimed.arrivalAt;
  return {
    band: claimed.band,
    waitMinutes: Math.max(0, (calledAt.getTime() - claimed.arrivalAt.getTime()) / 60_000),
  };
}

export interface CallNextOptions {
  /**
   * §19 demo bots only: choose among simulated visits, so a bot never takes a real
   * patient the presenter's doctor is waiting for. The same §7.5 choice runs on the
   * filtered lanes. Humans never pass this.
   */
  simulatedOnly?: boolean;
}

export async function callNext(
  ctx: TransitionCtx,
  opts: CallNextOptions = {},
): Promise<CallResult> {
  const doctorId = requireDoctor(ctx);
  const doctor = await Doctor.findById(doctorId).lean();
  if (!doctor) throw new HttpError(404, 'NOT_FOUND', 'Doctor not found');
  const s = toQueueSettings(await getSettings());
  const date = istDate(ctx.now);
  const roster = await lockDoctor(doctorId, ctx.now);

  let claimed: LeanVisit | null = null;
  let lane: 'NEW' | 'REVIEW' = 'NEW';
  let newSinceReview = roster.newSinceReview;
  try {
    while (!claimed) {
      const [allNews, allReviews, statuses] = await Promise.all([
        loadNewLane(doctor.deptCode),
        loadReviewLane(doctor.deptCode),
        rosterStatuses(date, doctor.deptCode),
      ]);
      const news = opts.simulatedOnly ? allNews.filter((v) => v.isSimulated) : allNews;
      const reviews = opts.simulatedOnly ? allReviews.filter((v) => v.isSimulated) : allReviews;
      const choice = chooseNext({
        reviews: callableReviews(reviews, doctorId.toString(), ctx.now, statuses),
        news: computeNewLaneOrder(news, ctx.now, s).map((r) => r.visit),
        newSinceReview: roster.newSinceReview,
        reviewInterleave: s.reviewInterleave,
      });
      if (!choice) {
        await unlockDoctor(roster._id); // E6: doctor stays AVAILABLE
        return { called: null, message: 'No patients waiting' };
      }
      // Validates T3 (NEW) / T14 (REVIEW) against the loaded state.
      assertTransition(choice.pick, byLane(choice.lane, 'T3', 'T14'));
      // null = lost the race (E4); the loop re-queries and tries the next candidate.
      claimed = await claimWaitingVisit(choice.pick._id, {
        doctorId,
        roomCode: roster.roomCode,
        now: ctx.now,
      });
      lane = choice.lane;
      newSinceReview = choice.newSinceReview;
    }
  } catch (err) {
    await unlockDoctor(roster._id); // nothing claimed: release the doctor
    throw err;
  }

  await Roster.updateOne({ _id: roster._id }, { $set: { newSinceReview } });
  await audit(ctx, 'CALL_NEXT', claimed._id, { lane, newSinceReview, ...callDetails(claimed) });
  await afterClaim(claimed);
  return { called: claimed, lane };
}

/**
 * T3 / T14 — §7.5 Call specific patient: any WAITING visit of the doctor's dept,
 * with a reason (≥ 5 chars); audited; does not change newSinceReview. May take a
 * review reserved for another doctor (approved Q6).
 */
export async function callSpecific(
  ctx: TransitionCtx,
  visitId: Types.ObjectId | string,
  reason: string,
): Promise<{ called: LeanVisit }> {
  const doctorId = requireDoctor(ctx);
  const trimmed = reason.trim();
  if (trimmed.length < CALL_SPECIFIC_MIN_REASON) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      `Reason must be at least ${CALL_SPECIFIC_MIN_REASON} characters`,
    );
  }
  const doctor = await Doctor.findById(doctorId).lean();
  if (!doctor) throw new HttpError(404, 'NOT_FOUND', 'Doctor not found');
  const visit = await loadVisit(visitId);
  if (visit.deptCode !== doctor.deptCode) {
    throw new HttpError(403, 'OTHER_DEPT', 'Patient is in another department');
  }
  assertTransition(visit, byLane(visit.lane, 'T3', 'T14'));

  const roster = await lockDoctor(doctorId, ctx.now);
  const claimed = await claimWaitingVisit(visit._id, {
    doctorId,
    roomCode: roster.roomCode,
    now: ctx.now,
  }).catch(async (err: unknown) => {
    await unlockDoctor(roster._id);
    throw err;
  });
  if (!claimed) {
    await unlockDoctor(roster._id);
    throw new HttpError(409, 'ALREADY_CALLED', 'Patient was just called by another doctor');
  }
  await audit(
    ctx,
    'CALL_SPECIFIC',
    claimed._id,
    { lane: claimed.lane, ...callDetails(claimed) },
    trimmed,
  );
  await afterClaim(claimed);
  return { called: claimed };
}

/** T4 (and the second half of T14): Start consult. */
export async function startConsult(
  ctx: TransitionCtx,
  visitId: Types.ObjectId | string,
): Promise<LeanVisit> {
  const doctorId = requireDoctor(ctx);
  const visit = await loadVisit(visitId);
  assertTransition(visit, 'T4');
  assertOwnPatient(visit, doctorId);
  const updated = await applyTransition(visit, 'T4', {
    set: { consultStartAt: ctx.now },
    unset: ['consultEndAt'], // a stale end would make a negative §7.7 duration
    filter: { doctorId: oid(doctorId) },
  });
  emitVisitAndQueue(updated);
  return updated;
}
