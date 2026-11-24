import { nanoid } from 'nanoid';
import { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import { Doctor } from '../../models/Doctor.js';
import type { Band, DeptCode } from '../../models/enums.js';
import { Roster } from '../../models/Roster.js';
import { getSettings } from '../../models/Settings.js';
import { TestOrder, type TestOrderDoc } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { emitEvent, queueChanged, testsChanged, visitChanged } from '../../socket/events.js';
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
  type TransitionCtx,
  withFreshToken,
} from './common.js';
import { appendReviewEntry } from './reviewNotes.js';
import { assertTransition, byLane } from './stateMachine.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ConsultNotes {
  chiefComplaint?: string;
  notes?: string;
  advice?: string;
}

/**
 * Notes go to `consult` for a first consult and to `review` for a review consult (§16).
 * A review never overwrites an earlier review: each non-empty review field is appended
 * under a dated heading (`appendReviewEntry`).
 */
function notesSet(
  visit: Pick<LeanVisit, 'lane' | 'review'>,
  now: Date,
  notes?: ConsultNotes,
): Record<string, unknown> {
  if (!notes) return {};
  if (visit.lane === 'REVIEW') {
    const out: Record<string, unknown> = {};
    for (const k of ['notes', 'advice'] as const) {
      const text = notes[k]?.trim();
      if (text) out[`review.${k}`] = appendReviewEntry(visit.review?.[k] ?? undefined, text, now);
    }
    return out;
  }
  return Object.fromEntries(
    Object.entries(notes)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [`consult.${k}`, v]),
  );
}

/**
 * The consult that ends now, appended to `Visit.consults` (approved §16 addition): kept
 * through check-in and later transitions, so both lanes' consults count in §7.7 and §20.2.
 * The transition's filter (IN_CONSULT, this doctor) keeps `consultStartAt` current.
 */
export function endedConsult(
  visit: Pick<LeanVisit, 'lane' | 'consultStartAt'>,
  doctorId: Types.ObjectId,
  now: Date,
): Record<string, unknown> | undefined {
  if (!visit.consultStartAt) return undefined;
  return {
    consults: { lane: visit.lane, startAt: visit.consultStartAt, endAt: now, doctorId },
  };
}

async function loadOwnInConsult(ctx: TransitionCtx, visitId: Types.ObjectId | string) {
  const doctorId = requireDoctor(ctx);
  const visit = await loadVisit(visitId);
  if (visit.status === 'IN_CONSULT') assertOwnPatient(visit, doctorId);
  return { doctorId, visit };
}

/** T8 / T15 — Complete: COMPLETED / TREATED, consult end recorded, doctor freed. */
export async function completeConsult(
  ctx: TransitionCtx,
  visitId: Types.ObjectId | string,
  notes?: ConsultNotes,
): Promise<LeanVisit> {
  const { doctorId, visit } = await loadOwnInConsult(ctx, visitId);
  const updated = await applyTransition(visit, byLane(visit.lane, 'T8', 'T15_COMPLETE'), {
    set: { consultEndAt: ctx.now, ...notesSet(visit, ctx.now, notes) },
    push: endedConsult(visit, doctorId, ctx.now),
    filter: { doctorId },
  });
  await freeDoctor(doctorId, visit.deptCode, ctx.now);
  emitVisitAndQueue(updated);
  return updated;
}

export type TestOrderInput = Pick<TestOrderDoc, 'testKey' | 'category' | 'locationCode'> & {
  note?: string;
};

/**
 * T9 / T15 — Order tests: TESTS_PENDING, TestOrders created, `reviewValidUntil =
 * now + reviewValidityDays` (reset on every order, E18), preferred doctor = this
 * doctor, doctor freed. Catalogue validation and fusion belong to §9/§10.
 * Orders are inserted first and the transition applied after; if the transition
 * loses (409), the orders are deleted, so no orphan orders reach the worklists.
 */
export async function orderTests(
  ctx: TransitionCtx,
  visitId: Types.ObjectId | string,
  tests: TestOrderInput[],
  notes?: ConsultNotes,
): Promise<{ visit: LeanVisit; orders: TestOrderDoc[] }> {
  if (tests.length === 0) throw new HttpError(400, 'VALIDATION_ERROR', 'Order at least one test');
  const s = await getSettings();
  const { doctorId, visit } = await loadOwnInConsult(ctx, visitId);
  const id = byLane(visit.lane, 'T9', 'T15_TESTS');
  assertTransition(visit, id);
  const orders = await TestOrder.insertMany(
    tests.map((t) => ({
      visitId: visit._id,
      testKey: t.testKey,
      category: t.category,
      locationCode: t.locationCode,
      token: visit.lane === 'REVIEW' ? (visit.reviewToken ?? visit.token) : visit.token,
      ...(t.note ? { note: t.note } : {}),
      status: 'ORDERED',
      orderedBy: oid(ctx.actor.userId),
      orderedAt: ctx.now,
      isSimulated: visit.isSimulated,
    })),
  );
  let updated: LeanVisit;
  try {
    updated = await applyTransition(visit, id, {
      set: {
        consultEndAt: ctx.now,
        reviewValidUntil: new Date(ctx.now.getTime() + s.reviewValidityDays * DAY_MS),
        preferredDoctorId: doctorId,
        ...notesSet(visit, ctx.now, notes),
      },
      unset: ['reviewReservedUntil', 'rejoinPosition', 'rejoinedAt'],
      push: endedConsult(visit, doctorId, ctx.now),
      filter: { doctorId },
    });
  } catch (err) {
    await TestOrder.deleteMany({ _id: { $in: orders.map((o) => o._id) } });
    throw err;
  }
  await freeDoctor(doctorId, visit.deptCode, ctx.now);
  emitVisitAndQueue(updated);
  emitEvent(testsChanged({ visitId: visit._id.toString(), publicId: visit.publicId, doctorId }));
  return { visit: updated, orders: orders.map((o) => o.toObject() as TestOrderDoc) };
}

export interface ReferInput {
  targetDept: DeptCode;
  note?: string;
  /** Doctor-selected band for the new visit; defaults to the original band (§7.6). */
  band?: Band;
  /** What the doctor typed on the consult/review screen (§17 addition, Prompt 6 review). */
  notes?: ConsultNotes;
}

/**
 * T10 / T15 — Refer (§7.6): current visit → COMPLETED / REFERRED; new WAITING visit
 * in the target dept's NEW lane that keeps the ORIGINAL `arrivalAt`, a copy of the
 * original triage with the chosen band (approved Q10), tag REFERRAL, and a new token.
 * Same dept is refused (E19). `noDoctorOnDuty` drives the staff warning (E20).
 * The new visit is created first and the original transitioned after; if that
 * transition loses (409), the new visit is deleted, so a failed refer never leaves
 * a stray WAITING visit (or a COMPLETED/REFERRED original with no referral).
 */
export async function refer(
  ctx: TransitionCtx,
  visitId: Types.ObjectId | string,
  input: ReferInput,
): Promise<{ original: LeanVisit; referral: LeanVisit; noDoctorOnDuty: boolean }> {
  const { doctorId, visit } = await loadOwnInConsult(ctx, visitId);
  const id = byLane(visit.lane, 'T10', 'T15_REFER');
  assertTransition(visit, id);
  if (input.targetDept === visit.deptCode) {
    throw new HttpError(409, 'SAME_DEPT_REFERRAL', 'Refer to a different department');
  }
  const newId = new Types.ObjectId();
  const date = istDate(ctx.now);
  const band = input.band ?? visit.band;
  const created = await withFreshToken(date, input.targetDept, 'NEW', (token) =>
    Visit.create({
      _id: newId,
      publicId: nanoid(10),
      patientId: visit.patientId,
      deptCode: input.targetDept,
      lane: 'NEW',
      status: 'WAITING',
      token,
      date,
      band,
      tags: ['REFERRAL'],
      triage: visit.triage,
      arrivalAt: visit.arrivalAt, // §7.6: keeps waiting credit
      referredFromVisitId: visit._id,
      isSimulated: visit.isSimulated,
    }),
  );
  const referral = created.toObject() as LeanVisit;

  let original: LeanVisit;
  try {
    original = await applyTransition(visit, id, {
      set: {
        consultEndAt: ctx.now,
        referredToVisitId: newId,
        ...notesSet(visit, ctx.now, input.notes),
      },
      push: endedConsult(visit, doctorId, ctx.now),
      filter: { doctorId },
    });
  } catch (err) {
    await Visit.deleteOne({ _id: newId });
    throw err;
  }

  const targetDoctors = await Doctor.find({ deptCode: input.targetDept }, { _id: 1 }).lean();
  const onDuty = await Roster.exists({
    date,
    doctorId: { $in: targetDoctors.map((d) => d._id) },
    status: { $ne: 'OFF_DUTY' },
  });

  await audit(ctx, 'REFERRAL', visit._id, {
    targetDept: input.targetDept,
    newVisitId: newId.toString(),
    band,
    ...(input.note ? { note: input.note } : {}),
  });
  await freeDoctor(doctorId, visit.deptCode, ctx.now);
  emitVisitAndQueue(original);
  emitEvent(visitChanged(referral));
  emitEvent(queueChanged(input.targetDept));
  return { original, referral, noDoctorOnDuty: !onDuty };
}
