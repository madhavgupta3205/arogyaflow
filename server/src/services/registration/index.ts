import type { Types } from 'mongoose';
import { z } from 'zod';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import { AuditLog } from '../../models/AuditLog.js';
import { DEPT_CODES, BANDS, type DeptCode, VISIT_TAGS } from '../../models/enums.js';
import { getSettings } from '../../models/Settings.js';
import { Visit } from '../../models/Visit.js';
import type { LeanVisit } from '../queue/queries.js';
import { MS_PER_MINUTE } from '../queue/types.js';
import { triageInputSchema } from '../triage/schema.js';
import { triageResultSchema, verifyTriageResult, type TriageMismatch } from '../triage/verify.js';
import { findOrCreatePatient, patientBodySchema } from '../patients/index.js';
import type { TransitionCtx } from '../visits/common.js';
import { buildSlip, type Slip } from './slip.js';
import { redirectToEmergency, registerVisit, type TriageInput } from '../visits/register.js';

const reason = z.string().trim().min(1).max(500);
const previewTokenSchema = z.string().min(1).max(60_000).optional();

/** §17.3 POST /visits body (+ `redFlagOverrideReason`, §17.3 keep-in-OPD note). */
export const registerBodySchema = z.object({
  patient: patientBodySchema,
  deptCode: z.enum(DEPT_CODES),
  followUp: z.boolean().default(false),
  triageInput: triageInputSchema,
  triageResult: triageResultSchema,
  finalBand: z.enum(BANDS),
  changeReason: reason.optional(),
  redFlagOverrideReason: reason.optional(),
  /** Prompt 9: the signed token from POST /triage/preview (always required, Prompt 9 review). */
  previewToken: previewTokenSchema,
});
export type RegisterBody = z.infer<typeof registerBodySchema>;

/** §17.3 POST /visits/emergency body; `deptCode` added (Visit requires one, approved). */
export const emergencyBodySchema = z.object({
  patient: patientBodySchema,
  deptCode: z.enum(DEPT_CODES),
  triageInput: triageInputSchema,
  triageResult: triageResultSchema,
  previewToken: previewTokenSchema,
});
export type EmergencyBody = z.infer<typeof emergencyBodySchema>;

/** Demo mode (§19): the bots register through these same functions with the flag set. */
export interface SimOpts {
  isSimulated?: boolean;
}

const MISMATCH_MESSAGES: Record<TriageMismatch, string> = {
  INPUT_MISMATCH: 'triageResult does not match triageInput; run the preview again',
  MISSING_RED_FLAG: 'triageResult is missing a red flag raised by the rules',
  MISSING_SYMPTOM: 'triageResult is missing a symptom found by the rules',
  SUGGESTION_TOO_LOW: 'triageResult suggests a lower band than the rules',
  NOT_RULES_ONLY: 'Without the LLM, triageResult must equal the rules-only result',
  TOKEN_REQUIRED: 'previewToken is required; run the preview again',
  TOKEN_INVALID: 'previewToken is not valid; run the preview again',
  TOKEN_EXPIRED: 'The triage preview has expired; run the preview again',
  TOKEN_INPUT_MISMATCH: 'triageInput differs from the signed preview; run the preview again',
  NOT_SIGNED_RESULT: 'triageResult differs from the signed preview; run the preview again',
};

/** HTTP error code per mismatch: the token ones get their own codes for the Staff Desk. */
function mismatchCode(m: TriageMismatch): string {
  if (m === 'TOKEN_REQUIRED') return 'TRIAGE_TOKEN_REQUIRED';
  if (m === 'TOKEN_EXPIRED') return 'TRIAGE_EXPIRED';
  return 'TRIAGE_MISMATCH';
}

/**
 * Verifies the client's triageResult and returns the one to store: always the signed
 * preview result (Prompt 9 review: the token is required for every llmStatus).
 */
async function checkTriage(
  body: {
    patient: { age: number };
    triageInput: RegisterBody['triageInput'];
    triageResult: RegisterBody['triageResult'];
    previewToken?: string | undefined;
  },
  now: Date,
): Promise<RegisterBody['triageResult']> {
  if (body.triageInput.age !== body.patient.age) {
    throw new HttpError(400, 'TRIAGE_MISMATCH', 'triageInput.age must equal patient.age');
  }
  const v = await verifyTriageResult(body.triageInput, body.triageResult, {
    previewToken: body.previewToken,
    now,
  });
  if (!v.ok) throw new HttpError(400, mismatchCode(v.mismatch), MISMATCH_MESSAGES[v.mismatch]);
  return v.result;
}

/**
 * E1: the patient's visits that block a new registration in `dept`:
 *  - any non-COMPLETED visit of that dept dated `date`, except a MISSED one whose
 *    rejoin window has passed (`missedBefore`), so E14 re-registration works right
 *    away instead of after the next housekeeping T7;
 *  - a REVIEW-lane visit WAITING, CALLED or IN_CONSULT in that dept, or MISSED and
 *    still inside its rejoin window, whatever its `date` (a review checked in today
 *    keeps the date of its first visit).
 */
function duplicateVisitFilter(
  patientId: Types.ObjectId,
  dept: DeptCode,
  date: string,
  missedBefore: Date,
) {
  return {
    patientId,
    deptCode: dept,
    $or: [
      {
        date,
        status: { $ne: 'COMPLETED' as const },
        $nor: [{ status: 'MISSED' as const, missedAt: { $lt: missedBefore } }],
      },
      { lane: 'REVIEW' as const, status: { $in: ['WAITING', 'CALLED', 'IN_CONSULT'] as const } },
      { lane: 'REVIEW' as const, status: 'MISSED' as const, missedAt: { $gte: missedBefore } },
    ],
  };
}

function duplicateError(v: LeanVisit): HttpError {
  const token = v.lane === 'REVIEW' ? (v.reviewToken ?? v.token) : v.token;
  return new HttpError(
    409,
    'DUPLICATE_VISIT',
    `Already registered in this department today (token ${token ?? '—'})`,
    { visitId: v._id.toString(), token, publicId: v.publicId },
  );
}

/**
 * §17.3 POST /visits: verify triage, find/create the patient, block E1 duplicates
 * (see `duplicateVisitFilter`),
 * then T1 via `registerVisit` (which enforces the §8.9 / E12 reasons and audits them).
 * Returns the visit and the §12.3 slip data (no band, no symptoms).
 */
export async function registerPatientVisit(
  ctx: TransitionCtx,
  body: RegisterBody,
  opts: SimOpts = {},
): Promise<{ visit: LeanVisit; slip: Slip }> {
  const triageResult = await checkTriage(body, ctx.now);
  const isSimulated = opts.isSimulated ?? false;
  const patient = await findOrCreatePatient(body.patient, { isSimulated });
  const date = istDate(ctx.now);
  const s = await getSettings();
  const missedBefore = new Date(ctx.now.getTime() - s.missedRejoinMinutes * MS_PER_MINUTE);
  const filter = duplicateVisitFilter(patient._id, body.deptCode, date, missedBefore);
  const existing = await Visit.findOne(filter).sort({ _id: 1 }).lean<LeanVisit>();
  if (existing) throw duplicateError(existing);

  const tags: (typeof VISIT_TAGS)[number][] = [];
  if (body.followUp) tags.push('FOLLOW_UP');
  if (triageResult.confidence === 'LOW') tags.push('NURSE_CHECK'); // E11, verified confidence

  const triage: TriageInput = {
    ...triageResult,
    changedByStaff: body.finalBand !== triageResult.suggestedBand,
    ...(body.changeReason ? { changeReason: body.changeReason } : {}),
  } as TriageInput;

  const visit = await registerVisit(ctx, {
    patientId: patient._id,
    deptCode: body.deptCode,
    band: body.finalBand,
    triage,
    tags,
    ...(body.redFlagOverrideReason ? { redFlagOverrideReason: body.redFlagOverrideReason } : {}),
    isSimulated,
  });

  // E1 double-submit race: if another registration slipped in, the earliest one wins.
  const first = await Visit.findOne(filter).sort({ _id: 1 }).lean<LeanVisit>();
  if (first && !first._id.equals(visit._id)) {
    await Promise.all([
      Visit.deleteOne({ _id: visit._id }),
      AuditLog.deleteMany({ visitId: visit._id }),
    ]);
    throw duplicateError(first);
  }

  return { visit, slip: await buildSlip(visit, ctx.now) };
}

/** §17.3 POST /visits/emergency → T2 (COMPLETED / EMERGENCY). */
export async function registerEmergency(
  ctx: TransitionCtx,
  body: EmergencyBody,
  opts: SimOpts = {},
): Promise<LeanVisit> {
  const triageResult = await checkTriage(body, ctx.now);
  const isSimulated = opts.isSimulated ?? false;
  const patient = await findOrCreatePatient(body.patient, { isSimulated });
  return redirectToEmergency(ctx, {
    patientId: patient._id,
    deptCode: body.deptCode,
    triage: { ...triageResult, changedByStaff: false } as TriageInput,
    isSimulated,
  });
}

export { buildSlip, type Slip } from './slip.js';
