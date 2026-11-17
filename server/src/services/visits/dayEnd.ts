import { Types } from 'mongoose';
import { istDateTime } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import type { DeptCode } from '../../models/enums.js';
import { getSettings } from '../../models/Settings.js';
import { Visit } from '../../models/Visit.js';
import type { LeanVisit } from '../queue/queries.js';
import { emitEvent, queueChanged, visitChanged } from '../../socket/events.js';
import { applyTransition, freeDoctor, type SystemCtx } from './common.js';
import type { TransitionId } from './stateMachine.js';

export interface DayEndResult {
  notSeen: number;
  reviewsBackToReady: number;
  noShow: number;
}

/**
 * T16 — OPD close (§6.3, §21 E24, approved Q7):
 *  - NEW lane WAITING/CALLED  → COMPLETED / NOT_SEEN_DAY_END
 *  - REVIEW lane WAITING/CALLED → REPORTS_READY (validity kept, reservation cleared;
 *    can check in next day)
 *  - MISSED (any lane)        → COMPLETED / NO_SHOW
 *  - TESTS_PENDING, REPORTS_READY, IN_CONSULT: untouched.
 * Only visits of `date` are touched: WAITING/CALLED that arrived before that day's
 * close, MISSED that were missed before it. A later run (e.g. next morning) never
 * closes the new day's patients.
 * Doctors of CALLED visits that are closed are set back to AVAILABLE on `date`'s roster.
 * Refuses to run before `opdCloseTime` on `date`.
 *
 * `opts.cutoff` replaces the close time as the "arrived/missed before" bound. The
 * housekeeping catch-up (E29) passes the end of a PAST day, so visits that arrived
 * after close on that day are closed too instead of waiting forever.
 */
export async function closeDay(
  ctx: SystemCtx,
  date: string,
  opts: { cutoff?: Date } = {},
): Promise<DayEndResult> {
  const s = await getSettings();
  const closeAt = istDateTime(date, s.opdCloseTime);
  if (ctx.now.getTime() < closeAt.getTime()) {
    throw new HttpError(409, 'OPD_STILL_OPEN', `OPD closes at ${s.opdCloseTime}`);
  }
  const cutoff = opts.cutoff ?? closeAt;
  if (cutoff.getTime() > ctx.now.getTime()) {
    throw new HttpError(409, 'CUTOFF_IN_FUTURE', 'Day-end cutoff must not be in the future');
  }
  const due = await Visit.find({
    $or: [
      { status: { $in: ['WAITING', 'CALLED'] }, arrivalAt: { $lt: cutoff } },
      { status: 'MISSED', missedAt: { $lt: cutoff } },
    ],
  }).lean<LeanVisit[]>();
  const result: DayEndResult = { notSeen: 0, reviewsBackToReady: 0, noShow: 0 };
  const freed: { doctorId: Types.ObjectId; dept: DeptCode }[] = [];

  for (const v of due) {
    const id: TransitionId =
      v.status === 'MISSED' ? 'T16_MISSED' : v.lane === 'NEW' ? 'T16_NEW' : 'T16_REVIEW';
    const update =
      id === 'T16_REVIEW'
        ? {
            unset: [
              'reviewReservedUntil',
              'rejoinPosition',
              'rejoinedAt',
              'doctorId',
              'roomCode',
              'calledAt',
            ],
          }
        : id === 'T16_NEW'
          ? { unset: ['rejoinPosition', 'rejoinedAt'] }
          : {};
    const updated = await applyTransition(v, id, update).catch(() => null); // raced: skip
    if (!updated) continue;
    if (v.status === 'CALLED' && v.doctorId) freed.push({ doctorId: v.doctorId, dept: v.deptCode });
    if (id === 'T16_NEW') result.notSeen++;
    else if (id === 'T16_REVIEW') result.reviewsBackToReady++;
    else result.noShow++;
    // T16_REVIEW unsets doctorId; the doctor who had called the patient must still hear it.
    emitEvent(visitChanged({ ...updated, doctorId: v.doctorId ?? updated.doctorId }));
    emitEvent(queueChanged(updated.deptCode));
  }
  for (const f of freed) await freeDoctor(f.doctorId, f.dept, ctx.now, date);
  return result;
}
