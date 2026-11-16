// Deterministic race tests. Both mocks pass through to the real functions unless a
// test sets up a race for the next call.
import type { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditLog } from '../../models/AuditLog.js';
import { Roster } from '../../models/Roster.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import {
  at,
  ctx,
  plusMin,
  register,
  rosterRow,
  setupHospital,
  staff,
  type Hospital,
} from '../../test/visitFixtures.js';
import { claimWaitingVisit } from '../queue/claim.js';
import { callNext, callSpecific, startConsult } from './call.js';
import { orderTests, refer } from './consult.js';
import { checkInReview, markReportsReady } from './reviews.js';

const race = vi.hoisted(() => ({
  /** Runs once, just before the next applyTransition: a concurrent request's write. */
  beforeTransition: null as null | ((visitId: Types.ObjectId) => Promise<void>),
}));

vi.mock('./common.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./common.js')>();
  return {
    ...real,
    applyTransition: async (...args: Parameters<typeof real.applyTransition>) => {
      const hook = race.beforeTransition;
      race.beforeTransition = null;
      if (hook) await hook(args[0]._id);
      return real.applyTransition(...args);
    },
  };
});

vi.mock('../queue/claim.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../queue/claim.js')>();
  return { ...real, claimWaitingVisit: vi.fn(real.claimWaitingVisit) };
});

useMemoryMongo();
let h: Hospital;
beforeEach(async () => {
  h = await setupHospital();
  race.beforeTransition = null;
  vi.mocked(claimWaitingVisit).mockClear();
});

const SUGAR = { testKey: 'SUGAR', category: 'LAB' as const, locationCode: 'L-1' };

async function inConsult(when: Date) {
  const v = await register(h, 'M', 'ROUTINE', when);
  await callSpecific(ctx(h.m1, plusMin(when, 1)), v._id, 'test setup');
  return startConsult(ctx(h.m1, plusMin(when, 2)), v._id);
}

/** A concurrent Complete lands first (e.g. a double click in another tab). */
const completedConcurrently = async (visitId: Types.ObjectId) => {
  await Visit.updateOne({ _id: visitId }, { $set: { status: 'COMPLETED', outcome: 'TREATED' } });
};

describe('refer / orderTests — losing the transition leaves nothing behind', () => {
  it('refer: transition loses → 409, the new referral visit is deleted, no audit', async () => {
    const v = await inConsult(at('09:00'));
    race.beforeTransition = completedConcurrently;

    await expect(refer(ctx(h.m1, at('09:10')), v._id, { targetDept: 'N' })).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    expect(await Visit.countDocuments({ deptCode: 'N' })).toBe(0);
    expect(await Visit.countDocuments({ referredFromVisitId: v._id })).toBe(0);
    const original = (await Visit.findById(v._id).lean())!;
    expect(original).toMatchObject({ status: 'COMPLETED', outcome: 'TREATED' });
    expect(original.referredToVisitId).toBeUndefined();
    expect(await AuditLog.countDocuments({ action: 'REFERRAL' })).toBe(0);
  });

  it('refer: the happy path still creates exactly one linked referral', async () => {
    const v = await inConsult(at('09:00'));
    const { original, referral } = await refer(ctx(h.m1, at('09:10')), v._id, { targetDept: 'N' });
    expect(original).toMatchObject({ status: 'COMPLETED', outcome: 'REFERRED' });
    expect(original.referredToVisitId).toEqual(referral._id);
    expect(await Visit.countDocuments({ deptCode: 'N', status: 'WAITING' })).toBe(1);
  });

  it('orderTests: transition loses → 409, the inserted orders are deleted', async () => {
    const v = await inConsult(at('09:00'));
    race.beforeTransition = completedConcurrently;

    await expect(
      orderTests(ctx(h.m1, at('09:10')), v._id, [
        SUGAR,
        { testKey: 'XRAY', category: 'RADIOLOGY', locationCode: 'R-1' },
      ]),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(await TestOrder.countDocuments()).toBe(0);
    const after = (await Visit.findById(v._id).lean())!;
    expect(after).toMatchObject({ status: 'COMPLETED', outcome: 'TREATED' });
    expect(after.reviewValidUntil).toBeUndefined();
  });

  it('orderTests: a visit not IN_CONSULT is refused before any order is inserted', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('09:00'));
    await callSpecific(ctx(h.m1, at('09:01')), v._id, 'test setup'); // CALLED, not IN_CONSULT
    await expect(orderTests(ctx(h.m1, at('09:05')), v._id, [SUGAR])).rejects.toMatchObject({
      status: 409,
    });
    expect(await TestOrder.countDocuments()).toBe(0);
  });
});

describe('E4 — another doctor wins the claim (deterministic)', () => {
  /** The rival (m2, room 102) claims the visit first; our claim then matches nothing. */
  function rivalWinsNextClaim(now: Date) {
    vi.mocked(claimWaitingVisit).mockImplementationOnce(async (visitId) => {
      await Visit.updateOne(
        { _id: visitId, status: 'WAITING' },
        { $set: { status: 'CALLED', doctorId: h.m2.doctorId, roomCode: '102', calledAt: now } },
      );
      return null;
    });
  }

  it('NEW lane: loser gets the second candidate; newSinceReview +1 once; roster BUSY', async () => {
    const first = await register(h, 'M', 'URGENT', at('10:00'));
    const second = await register(h, 'M', 'ROUTINE', at('10:05'));
    rivalWinsNextClaim(at('10:30'));

    const r = await callNext(ctx(h.m1, at('10:30')));

    const claims = vi.mocked(claimWaitingVisit).mock.calls;
    expect(claims.map(([id]) => id.toString())).toEqual([
      first._id.toString(),
      second._id.toString(),
    ]);
    expect(r.called?._id).toEqual(second._id);
    expect(r).toMatchObject({ lane: 'NEW', called: { status: 'CALLED', roomCode: '101' } });
    expect(r.called?.doctorId).toEqual(h.m1.doctorId);
    expect(await Visit.findById(first._id).lean()).toMatchObject({
      status: 'CALLED',
      doctorId: h.m2.doctorId,
    });
    expect(await rosterRow(h.m1)).toMatchObject({ status: 'BUSY', newSinceReview: 1 });
    const audits = await AuditLog.find({ action: 'CALL_NEXT' }).lean();
    expect(audits).toHaveLength(1);
    expect(audits[0]?.visitId).toEqual(second._id);
  });

  it('lost review claim: falls back to the New lane and counts it (3 → 4); roster BUSY', async () => {
    // A review checked in for m1, plus one new patient.
    const rv = await register(h, 'M', 'ROUTINE', at('09:00'));
    await callSpecific(ctx(h.m1, at('09:01')), rv._id, 'test setup');
    await startConsult(ctx(h.m1, at('09:02')), rv._id);
    await orderTests(ctx(h.m1, at('09:05')), rv._id, [SUGAR]);
    await TestOrder.updateMany({ visitId: rv._id }, { $set: { status: 'COMPLETED' } });
    await markReportsReady(rv._id);
    await checkInReview(ctx(staff, at('10:00')), rv._id);
    const fresh = await register(h, 'M', 'ROUTINE', at('10:05'));
    await Roster.updateOne({ doctorId: h.m1.doctorId }, { $set: { newSinceReview: 3 } });
    vi.mocked(claimWaitingVisit).mockClear(); // drop the setup's own claim
    rivalWinsNextClaim(at('10:30'));

    const r = await callNext(ctx(h.m1, at('10:30')));

    const claims = vi.mocked(claimWaitingVisit).mock.calls;
    expect(claims.map(([id]) => id.toString())).toEqual([rv._id.toString(), fresh._id.toString()]);
    expect(r).toMatchObject({ lane: 'NEW' });
    expect(r.called?._id).toEqual(fresh._id);
    expect(await rosterRow(h.m1)).toMatchObject({ status: 'BUSY', newSinceReview: 4 });
  });

  it('every candidate lost → "No patients waiting" and the doctor is AVAILABLE again', async () => {
    await register(h, 'M', 'ROUTINE', at('10:00'));
    rivalWinsNextClaim(at('10:30'));
    const r = await callNext(ctx(h.m1, at('10:30')));
    expect(r).toEqual({ called: null, message: 'No patients waiting' });
    expect(await rosterRow(h.m1)).toMatchObject({ status: 'AVAILABLE', newSinceReview: 0 });
  });
});
