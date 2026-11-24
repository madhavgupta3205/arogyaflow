import { nanoid } from 'nanoid';
import { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import type { Band, DeptCode } from '../../models/enums.js';
import { Visit, type VisitDoc } from '../../models/Visit.js';
import { emitEvent, queueChanged } from '../../socket/events.js';
import type { LeanVisit } from '../queue/queries.js';
import { audit, oid, withFreshToken, type TransitionCtx } from './common.js';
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
  /**
   * §8.9 / E12 "Not an emergency — keep in OPD": mandatory when the triage raised
   * red flags. Kept in the RED_FLAG_OVERRIDDEN audit entry (not a Visit field).
   */
  redFlagOverrideReason?: string;
  /** §19.3 demo mode: the visit is simulated (Reset deletes it). */
  isSimulated?: boolean;
}

/**
 * T1: staff confirm the triage band → WAITING in the NEW lane with a token,
 * `arrivalAt = now`.
 * §8.9 / E12: with red flags, keeping the patient in OPD needs `redFlagOverrideReason`
 * (400 otherwise) and writes RED_FLAG_OVERRIDDEN. A band different from the suggested
 * one needs `triage.changeReason` (400 otherwise) and writes BAND_CHANGED with it.
 * Both checks run before a token is used up.
 */
export async function registerVisit(ctx: TransitionCtx, input: RegisterInput): Promise<LeanVisit> {
  const overrideReason = input.redFlagOverrideReason?.trim();
  const changeReason = input.triage.changeReason?.trim();
  const redFlags = input.triage.redFlags;
  const bandChanged = input.band !== input.triage.suggestedBand;
  if (redFlags.length > 0 && !overrideReason) {
    throw new HttpError(
      400,
      'RED_FLAG_OVERRIDE_REASON_REQUIRED',
      'Red flags raised: give a reason to keep the patient in OPD',
    );
  }
  if (bandChanged && !changeReason) {
    throw new HttpError(
      400,
      'BAND_CHANGE_REASON_REQUIRED',
      'Changing the suggested band needs a reason',
    );
  }

  const date = istDate(ctx.now);
  const t = TRANSITIONS.T1;
  const visit = await withFreshToken(date, input.deptCode, 'NEW', (token) =>
    Visit.create({
      publicId: nanoid(10), // PRD §12.2
      patientId: oid(input.patientId),
      deptCode: input.deptCode,
      lane: 'NEW',
      status: t.to,
      token,
      date,
      band: input.band,
      tags: input.tags ?? [],
      triage: input.triage,
      arrivalAt: ctx.now,
      isSimulated: input.isSimulated ?? false,
    }),
  );
  if (redFlags.length > 0) {
    await audit(
      ctx,
      'RED_FLAG_OVERRIDDEN',
      visit._id,
      { redFlags, band: input.band },
      overrideReason,
    );
  }
  if (bandChanged) {
    await audit(
      ctx,
      'BAND_CHANGED',
      visit._id,
      { from: input.triage.suggestedBand, to: input.band },
      changeReason,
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
    isSimulated: input.isSimulated ?? false,
  });
  await audit(ctx, 'REDIRECT_EMERGENCY', visit._id, { redFlags: input.triage.redFlags });
  emitEvent(queueChanged(input.deptCode));
  return visit.toObject() as LeanVisit;
}
