import { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import { AuditLog } from '../../models/AuditLog.js';
import { Counter, counterId } from '../../models/Counter.js';
import type { AUDIT_ACTIONS, DeptCode, Lane, Role } from '../../models/enums.js';
import { Roster } from '../../models/Roster.js';
import { Visit } from '../../models/Visit.js';
import { formatToken } from '../../seed/tokens.js';
import { emitEvent, queueChanged, rosterChanged, visitChanged } from '../../socket/events.js';
import type { LeanVisit } from '../queue/queries.js';
import { assertTransition, fromFilter, toSet, type TransitionId } from './stateMachine.js';

type Id = Types.ObjectId | string;

export interface Actor {
  userId: Id;
  role: Role;
  /** Set for DOCTOR actors (User.doctorId). */
  doctorId?: Id;
}

/** Every user-triggered transition gets the clock and the actor; system ones only the clock. */
export interface TransitionCtx {
  now: Date;
  actor: Actor;
}
export interface SystemCtx {
  now: Date;
}

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export function oid(id: Id): Types.ObjectId {
  return typeof id === 'string' ? new Types.ObjectId(id) : id;
}

export function requireDoctor(ctx: TransitionCtx): Types.ObjectId {
  if (ctx.actor.role !== 'DOCTOR' || !ctx.actor.doctorId) {
    throw new HttpError(403, 'FORBIDDEN', 'Only a doctor can do this');
  }
  return oid(ctx.actor.doctorId);
}

export async function loadVisit(id: Id): Promise<LeanVisit> {
  const v = await Visit.findById(id).lean<LeanVisit>();
  if (!v) throw new HttpError(404, 'NOT_FOUND', 'Visit not found');
  return v;
}

/** Doctor actions on a called/in-consult visit: only the doctor who called it. */
export function assertOwnPatient(visit: LeanVisit, doctorId: Types.ObjectId): void {
  if (!visit.doctorId || !visit.doctorId.equals(doctorId)) {
    throw new HttpError(403, 'NOT_YOUR_PATIENT', 'This patient was called by another doctor');
  }
}

/**
 * Applies a §6.3 transition atomically: the from-state is part of the filter, so a
 * concurrent transition on the same visit makes this one fail with 409 instead of
 * silently overwriting. Callers run assertTransition first for a clear message.
 */
export async function applyTransition(
  visit: LeanVisit,
  id: TransitionId,
  update: {
    set?: Record<string, unknown>;
    unset?: string[];
    inc?: Record<string, number>;
    addToSet?: Record<string, unknown>;
    push?: Record<string, unknown>;
    filter?: Record<string, unknown>;
  } = {},
): Promise<LeanVisit> {
  assertTransition(visit, id);
  const doc = await Visit.findOneAndUpdate(
    { _id: visit._id, ...fromFilter(id), ...update.filter },
    {
      $set: { ...toSet(id), ...update.set },
      ...(update.unset?.length
        ? { $unset: Object.fromEntries(update.unset.map((k) => [k, 1])) }
        : {}),
      ...(update.inc ? { $inc: update.inc } : {}),
      ...(update.addToSet ? { $addToSet: update.addToSet } : {}),
      ...(update.push ? { $push: update.push } : {}),
    },
    { returnDocument: 'after' },
  ).lean<LeanVisit>();
  if (!doc) {
    throw new HttpError(409, 'CONFLICT', `Visit changed concurrently; ${id} not applied`);
  }
  return doc;
}

/** §12.1 token from the atomic per-(date, dept, lane) counter. */
export async function nextToken(date: string, dept: DeptCode, lane: Lane): Promise<string> {
  const c = await Counter.findOneAndUpdate(
    { _id: counterId(date, dept, lane) },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  if (!c) throw new Error('Counter upsert returned no document');
  return formatToken(dept, lane, c.seq);
}

/** Attempts at a token before giving up (each duplicate takes the next counter value). */
export const TOKEN_ATTEMPTS = 10;

/** True for a duplicate-key error on the (date, token) or (reviewDate, reviewToken) index. */
export function isDuplicateTokenError(err: unknown, lane: Lane): boolean {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> } | null;
  if (e?.code !== 11000) return false;
  return !!e.keyPattern && (lane === 'NEW' ? 'token' : 'reviewToken') in e.keyPattern;
}

/**
 * Runs `use` with a fresh §12.1 token; if the write hits the unique token index (a
 * counter put back by demo Reset while a real registration was in flight), it retries
 * with the next counter value, so a token is never stored twice on one day.
 */
export async function withFreshToken<T>(
  date: string,
  dept: DeptCode,
  lane: Lane,
  use: (token: string) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const token = await nextToken(date, dept, lane);
    try {
      return await use(token);
    } catch (err) {
      if (attempt >= TOKEN_ATTEMPTS || !isDuplicateTokenError(err, lane)) throw err;
    }
  }
}

/** The token a visit holds now: the review token in the Review lane. */
export function currentToken(v: {
  lane?: string | null;
  token?: string | null;
  reviewToken?: string | null;
}): string | null {
  return (v.lane === 'REVIEW' ? v.reviewToken : undefined) ?? v.token ?? null;
}

export async function audit(
  ctx: TransitionCtx,
  action: AuditAction,
  visitId: Id | undefined,
  details: Record<string, unknown> = {},
  reason?: string,
): Promise<void> {
  const v = visitId
    ? await Visit.findById(oid(visitId), {
        isSimulated: 1,
        lane: 1,
        token: 1,
        reviewToken: 1,
      }).lean()
    : null;
  // §19.3: an entry about a simulated visit is simulated too, whoever acted (a human
  // doctor calling a demo patient), so Reset removes it with the visit.
  const sim = !!v?.isSimulated;
  await AuditLog.create({
    at: ctx.now,
    actorUserId: oid(ctx.actor.userId),
    actorRole: ctx.actor.role,
    action,
    ...(visitId ? { visitId: oid(visitId) } : {}),
    // The lane and token the visit holds now (Prompt 13 review), so the audit row shows
    // the token the patient had when it happened, even after a later review check-in.
    details: v ? { lane: v.lane, token: currentToken(v), ...details } : details,
    ...(reason ? { reason } : {}),
    isSimulated: sim,
  });
}

/**
 * Frees the doctor (BUSY → AVAILABLE) on the roster of `date` (default: today's);
 * leaves BREAK/OFF_DUTY alone.
 */
export async function freeDoctor(
  doctorId: Id,
  dept: DeptCode,
  now: Date,
  date: string = istDate(now),
): Promise<void> {
  const r = await Roster.updateOne(
    { date, doctorId: oid(doctorId), status: 'BUSY' },
    { $set: { status: 'AVAILABLE' } },
  );
  if (r.modifiedCount > 0) emitEvent(rosterChanged(dept));
}

/** The usual §15 pair after a visit changes: refetch the visit and the dept's queues. */
export function emitVisitAndQueue(visit: LeanVisit): void {
  emitEvent(visitChanged(visit));
  emitEvent(queueChanged(visit.deptCode));
}
