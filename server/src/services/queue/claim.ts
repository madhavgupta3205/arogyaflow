import type { Types } from 'mongoose';
import type { DeptCode, Lane } from '../../models/enums.js';
import { Visit } from '../../models/Visit.js';
import type { LeanVisit } from './queries.js';

/**
 * PRD §7.5 atomic claim: only a visit that is still WAITING can be claimed.
 * Two doctors racing for the same visit → exactly one gets it; the other gets null.
 */
export function claimWaitingVisit(
  visitId: Types.ObjectId,
  claim: { doctorId: Types.ObjectId; roomCode: string; now: Date },
): Promise<LeanVisit | null> {
  return Visit.findOneAndUpdate(
    { _id: visitId, status: 'WAITING' },
    {
      $set: {
        status: 'CALLED',
        doctorId: claim.doctorId,
        roomCode: claim.roomCode,
        calledAt: claim.now,
      },
      $unset: { rejoinPosition: 1 },
    },
    { returnDocument: 'after' },
  ).lean<LeanVisit>();
}

/**
 * §7.4 (approved Q1): after each claim in a dept + lane, every rejoined visit
 * still waiting there moves one slot closer (floor 0, enforced by the filter).
 */
export async function decrementRejoinSlots(dept: DeptCode, lane: Lane): Promise<void> {
  await Visit.updateMany(
    { deptCode: dept, lane, status: 'WAITING', rejoinPosition: { $gt: 0 } },
    { $inc: { rejoinPosition: -1 } },
  );
}
