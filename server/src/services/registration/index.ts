import type { Types } from 'mongoose';
import { z } from 'zod';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import { AuditLog } from '../../models/AuditLog.js';
import { Department } from '../../models/Department.js';
import { DEPT_CODES, BANDS, type DeptCode, VISIT_TAGS } from '../../models/enums.js';
import { getSettings } from '../../models/Settings.js';
import { Visit } from '../../models/Visit.js';
import { getWaitEstimate, type LeanVisit } from '../queue/queries.js';
import { MS_PER_MINUTE } from '../queue/types.js';
import type { WaitEstimate } from '../queue/estimateWait.js';
import { triageInputSchema } from '../triage/schema.js';
import { triageResultSchema, verifyTriageResult } from '../triage/verify.js';
import { findOrCreatePatient, patientBodySchema } from '../patients/index.js';
import type { TransitionCtx } from '../visits/common.js';
import { redirectToEmergency, registerVisit, type TriageInput } from '../visits/register.js';

const reason = z.string().trim().min(1).max(500);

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
});
export type RegisterBody = z.infer<typeof registerBodySchema>;

/** §17.3 POST /visits/emergency body; `deptCode` added (Visit requires one, approved). */
export const emergencyBodySchema = z.object({
  patient: patientBodySchema,
  deptCode: z.enum(DEPT_CODES),
  triageInput: triageInputSchema,
  triageResult: triageResultSchema,
});
export type EmergencyBody = z.infer<typeof emergencyBodySchema>;

const MISMATCH_MESSAGES = {
  INPUT_MISMATCH: 'triageResult does not match triageInput; run the preview again',
  MISSING_RED_FLAG: 'triageResult is missing a red flag raised by the rules',
  MISSING_SYMPTOM: 'triageResult is missing a symptom found by the rules',
  SUGGESTION_TOO_LOW: 'triageResult suggests a lower band than the rules',
  NOT_RULES_ONLY: 'Without the LLM, triageResult must equal the rules-only result',
} as const;

/** Verifies the client's triageResult; returns the one to store (server-built reasons). */
async function checkTriage(body: {
  patient: { age: number };
  triageInput: RegisterBody['triageInput'];
  triageResult: RegisterBody['triageResult'];
}): Promise<RegisterBody['triageResult']> {
  if (body.triageInput.age !== body.patient.age) {
    throw new HttpError(400, 'TRIAGE_MISMATCH', 'triageInput.age must equal patient.age');
  }
  const v = await verifyTriageResult(body.triageInput, body.triageResult);
  if (!v.ok) throw new HttpError(400, 'TRIAGE_MISMATCH', MISMATCH_MESSAGES[v.mismatch]);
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

export interface Slip {
  token: string;
  deptCode: DeptCode;
  deptName: string;
  deptNameHi: string;
  lane: 'NEW';
  issuedAt: Date;
  publicId: string;
  /** §12.2 patient link path; the client prefixes its host. */
  patientPath: string;
  estimate: WaitEstimate | null;
  maxWaitMinutes: number;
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
): Promise<{ visit: LeanVisit; slip: Slip }> {
  const triageResult = await checkTriage(body);
  const patient = await findOrCreatePatient(body.patient);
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

  const [dept, wait] = await Promise.all([
    Department.findOne({ code: body.deptCode }).lean(),
    getWaitEstimate(visit._id, ctx.now),
  ]);
  return {
    visit,
    slip: {
      token: visit.token ?? '',
      deptCode: body.deptCode,
      deptName: dept?.name ?? body.deptCode,
      deptNameHi: dept?.nameHi ?? body.deptCode,
      lane: 'NEW',
      issuedAt: visit.arrivalAt,
      publicId: visit.publicId,
      patientPath: `/p/${visit.publicId}`,
      estimate: wait?.estimate ?? null,
      maxWaitMinutes: s.maxWaitMinutes,
    },
  };
}

/** §17.3 POST /visits/emergency → T2 (COMPLETED / EMERGENCY). */
export async function registerEmergency(
  ctx: TransitionCtx,
  body: EmergencyBody,
): Promise<LeanVisit> {
  const triageResult = await checkTriage(body);
  const patient = await findOrCreatePatient(body.patient);
  return redirectToEmergency(ctx, {
    patientId: patient._id,
    deptCode: body.deptCode,
    triage: { ...triageResult, changedByStaff: false } as TriageInput,
  });
}
