import { nanoid } from 'nanoid';
import { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import type { Band, DeptCode } from '../../models/enums.js';
import { Visit, type VisitDoc } from '../../models/Visit.js';
import { emitEvent, queueChanged } from '../../socket/events.js';
import type { LeanVisit } from '../queue/queries.js';
import { audit, nextToken, oid, type TransitionCtx } from './common.js';
import { TRANSITIONS } from './stateMachine.js';

/** The triage record as confirmed at the desk (built by the triage pipeline, Prompt 3). */
export type TriageInput = NonNullable<VisitDoc['triage']>;

export interface RegisterInput {
  patientId: Types.ObjectId | string;
  deptCode: DeptCode;
  /** The band staff confirmed (may differ from triage.suggestedBand). */
  band: Band;
  triage: TriageInput;
  tags?: VisitDoc['tags'];
}

/**
 * T1: staff confirm the triage band → WAITING in the NEW lane with a token,
 * `arrivalAt = now`. Writes BAND_CHANGED if staff changed the suggested band.
 */
export async function registerVisit(ctx: TransitionCtx, input: RegisterInput): Promise<LeanVisit> {
  const date = istDate(ctx.now);
  const t = TRANSITIONS.T1;
  const visit = await Visit.create({
    publicId: nanoid(10), // PRD §12.2
    patientId: oid(input.patientId),
    deptCode: input.deptCode,
    lane: 'NEW',
    status: t.to,
    token: await nextToken(date, input.deptCode, 'NEW'),
    date,
    band: input.band,
    tags: input.tags ?? [],
    triage: input.triage,
    arrivalAt: ctx.now,
  });
  if (input.band !== input.triage.suggestedBand) {
    await audit(
      ctx,
      'BAND_CHANGED',
      visit._id,
      { from: input.triage.suggestedBand, to: input.band },
      input.triage.changeReason ?? undefined,
    );
  }
  emitEvent(queueChanged(input.deptCode));
  return visit.toObject() as LeanVisit;
}

/**
 * T2: staff confirm the red-flag redirect → COMPLETED / EMERGENCY. No OPD token;
 * the record is kept for the Emergency handoff list. Lane NEW (approved Q9).
 */
export async function redirectToEmergency(
  ctx: TransitionCtx,
  input: Omit<RegisterInput, 'band'> & { band?: Band },
): Promise<LeanVisit> {
  const t = TRANSITIONS.T2;
  const visit = await Visit.create({
    publicId: nanoid(10),
    patientId: oid(input.patientId),
    deptCode: input.deptCode,
    lane: 'NEW',
    status: t.to,
    outcome: t.outcome,
    date: istDate(ctx.now),
    band: input.band ?? input.triage.suggestedBand,
    tags: input.tags ?? [],
    triage: input.triage,
    arrivalAt: ctx.now,
  });
  await audit(ctx, 'REDIRECT_EMERGENCY', visit._id, { redFlags: input.triage.redFlags });
  emitEvent(queueChanged(input.deptCode));
  return visit.toObject() as LeanVisit;
}
