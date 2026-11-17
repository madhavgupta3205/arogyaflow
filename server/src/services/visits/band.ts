import type { Types } from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import type { Band } from '../../models/enums.js';
import { Visit } from '../../models/Visit.js';
import type { LeanVisit } from '../queue/queries.js';
import { audit, emitVisitAndQueue, loadVisit, type TransitionCtx } from './common.js';

/**
 * §17.5 POST /visits/:id/band — staff or doctor change the band with a reason (§8.9).
 * Not a §6.3 transition: the status is unchanged. Allowed on any visit that is not
 * COMPLETED. The update is conditional on the band read, so two concurrent changes
 * can't both be audited against the same "from".
 */
export async function changeBand(
  ctx: TransitionCtx,
  visitId: Types.ObjectId | string,
  band: Band,
  reason: string,
): Promise<LeanVisit> {
  const trimmed = reason.trim();
  if (!trimmed) {
    throw new HttpError(400, 'BAND_CHANGE_REASON_REQUIRED', 'Changing the band needs a reason');
  }
  const visit = await loadVisit(visitId);
  if (visit.status === 'COMPLETED') {
    throw new HttpError(409, 'INVALID_TRANSITION', 'The visit is already completed');
  }
  if (visit.band === band) {
    throw new HttpError(400, 'BAND_UNCHANGED', `The band is already ${band}`);
  }
  const updated = await Visit.findOneAndUpdate(
    { _id: visit._id, band: visit.band, status: { $ne: 'COMPLETED' } },
    { $set: { band } },
    { returnDocument: 'after' },
  ).lean<LeanVisit>();
  if (!updated)
    throw new HttpError(409, 'CONFLICT', 'Visit changed concurrently; band not changed');
  await audit(ctx, 'BAND_CHANGED', visit._id, { from: visit.band, to: band }, trimmed);
  emitVisitAndQueue(updated);
  return updated;
}
