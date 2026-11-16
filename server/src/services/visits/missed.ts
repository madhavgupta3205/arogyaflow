import type { Types } from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import { getSettings } from '../../models/Settings.js';
import { Visit } from '../../models/Visit.js';
import { MS_PER_MINUTE } from '../queue/types.js';
import type { LeanVisit } from '../queue/queries.js';
import {
  applyTransition,
  assertOwnPatient,
  audit,
  emitVisitAndQueue,
  freeDoctor,
  loadVisit,
  oid,
  requireDoctor,
  type SystemCtx,
  type TransitionCtx,
} from './common.js';
import { assertTransition } from './stateMachine.js';

/**
 * T5 — Not here (§7.4): CALLED → MISSED, `missedAt = now`, doctor freed.
 * If the visit already used its rejoins (`maxRejoins`), it is the second miss:
 * T7 follows straight away → COMPLETED / NO_SHOW (E13).
 */
export async function markNotHere(
  ctx: TransitionCtx,
  visitId: Types.ObjectId | string,
): Promise<LeanVisit> {
  const doctorId = requireDoctor(ctx);
  const s = await getSettings();
  const visit = await loadVisit(visitId);
  assertTransition(visit, 'T5');
  assertOwnPatient(visit, doctorId);

  let updated = await applyTransition(visit, 'T5', {
    set: { missedAt: ctx.now },
    filter: { doctorId: oid(doctorId) },
  });
  const secondMiss = updated.rejoinCount >= s.maxRejoins;
  if (secondMiss) updated = await applyTransition(updated, 'T7');

  await audit(ctx, 'NOT_HERE', visit._id, {
    calledAt: visit.calledAt,
    secondMiss,
  });
  await freeDoctor(doctorId, visit.deptCode, ctx.now);
  emitVisitAndQueue(updated);
  return updated;
}

/**
 * T6 — staff Rejoin within the window (§7.4): MISSED → WAITING, same lane and token,
 * `rejoinPosition = settings.rejoinPosition`, `rejoinCount += 1`, tag REJOINED.
 * After the window → 409 (E14: re-register for a new token).
 */
export async function rejoin(
  ctx: TransitionCtx,
  visitId: Types.ObjectId | string,
): Promise<LeanVisit> {
  const s = await getSettings();
  const visit = await loadVisit(visitId);
  assertTransition(visit, 'T6');
  if (visit.rejoinCount >= s.maxRejoins) {
    throw new HttpError(409, 'MAX_REJOINS', 'This visit has already rejoined once');
  }
  const elapsed = ctx.now.getTime() - (visit.missedAt?.getTime() ?? 0);
  if (elapsed > s.missedRejoinMinutes * MS_PER_MINUTE) {
    throw new HttpError(
      409,
      'REJOIN_WINDOW_EXPIRED',
      `Rejoin window of ${s.missedRejoinMinutes} min has passed; register again`,
    );
  }
  const updated = await applyTransition(visit, 'T6', {
    set: { rejoinPosition: s.rejoinPosition, rejoinedAt: ctx.now },
    inc: { rejoinCount: 1 },
    addToSet: { tags: 'REJOINED' },
    unset: ['doctorId', 'roomCode'],
  });
  await audit(ctx, 'REJOIN', visit._id, { rejoinPosition: s.rejoinPosition });
  emitVisitAndQueue(updated);
  return updated;
}

/** T7 (system) — MISSED longer than the rejoin window → COMPLETED / NO_SHOW. Returns the count. */
export async function expireMissed(ctx: SystemCtx): Promise<number> {
  const s = await getSettings();
  const cutoff = new Date(ctx.now.getTime() - s.missedRejoinMinutes * MS_PER_MINUTE);
  const due = await Visit.find({ status: 'MISSED', missedAt: { $lt: cutoff } }).lean<LeanVisit[]>();
  let n = 0;
  for (const v of due) {
    const updated = await applyTransition(v, 'T7').catch(() => null); // raced: already handled
    if (updated) {
      n++;
      emitVisitAndQueue(updated);
    }
  }
  return n;
}
