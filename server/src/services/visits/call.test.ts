import { Types } from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../../models/AuditLog.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import {
  at,
  ctx,
  plusMin,
  register,
  roster,
  rosterRow,
  setStatus,
  setupHospital,
  staff,
  useRecordedEvents,
  type Hospital,
} from '../../test/visitFixtures.js';
import { claimWaitingVisit } from '../queue/claim.js';
import { getWaitEstimate } from '../queue/queries.js';
import { callNext, callSpecific, startConsult } from './call.js';
import type { Actor } from './common.js';
import { completeConsult, orderTests } from './consult.js';
import { markNotHere, rejoin } from './missed.js';
import { markReportsReady, checkInReview } from './reviews.js';

useMemoryMongo();
const events = useRecordedEvents();
let h: Hospital;
beforeEach(async () => {
  h = await setupHospital();
});

/** A Medicine visit that m1 saw, ordered SUGAR for, and whose report is ready; checked in at `checkIn`. */
async function reviewWaiting(checkIn: Date, doctor: Actor = h.m1) {
  const v = await register(h, 'M', 'ROUTINE', plusMin(checkIn, -120));
  await callSpecific(ctx(doctor, plusMin(checkIn, -110)), v._id, 'setup review');
  await startConsult(ctx(doctor, plusMin(checkIn, -109)), v._id);
  await orderTests(ctx(doctor, plusMin(checkIn, -105)), v._id, [
    { testKey: 'SUGAR', category: 'LAB', locationCode: 'L-1' },
  ]);
  await TestOrder.updateMany({ visitId: v._id }, { $set: { status: 'COMPLETED' } });
  await markReportsReady(v._id);
  return checkInReview(ctx(staff, checkIn), v._id);
}

/** Call next, then finish the consult so the doctor is free again. Returns the lane picked. */
async function callAndFinish(doctor: Actor, now: Date): Promise<string | null> {
  const r = await callNext(ctx(doctor, now));
  if (!r.called) return null;
  await startConsult(ctx(doctor, now), r.called._id);
  await completeConsult(ctx(doctor, now), r.called._id);
  return r.called.lane === 'NEW' ? r.called.token! : r.called.reviewToken!;
}

describe('callNext — T3 (§7.5)', () => {
  it('calls the top of the New lane: CALLED, room, doctor BUSY, events, CALL_NEXT audit', async () => {
    await register(h, 'M', 'ROUTINE', at('10:00'));
    const b = await register(h, 'M', 'URGENT', at('10:50'));
    events.length = 0;
    const r = await callNext(ctx(h.m1, at('11:00')));
    expect(r.called?._id.equals(b._id)).toBe(true); // §7.2 worked example: B first
    expect(r.called).toMatchObject({ status: 'CALLED', roomCode: '101', calledAt: at('11:00') });
    expect((await rosterRow(h.m1))?.status).toBe('BUSY');
    expect(events.map((e) => e.event)).toEqual(
      expect.arrayContaining(['visit:called', 'visit:changed', 'queue:changed', 'roster:changed']),
    );
    expect(events.find((e) => e.event === 'visit:called')?.payload).toEqual({
      token: 'M-002',
      roomCode: '101',
      roomName: 'Room 101',
      dept: 'M',
      lane: 'NEW',
    });
    expect(await AuditLog.countDocuments({ action: 'CALL_NEXT', visitId: b._id })).toBe(1);
  });

  it('E3: a doctor with an active patient gets 409', async () => {
    await register(h, 'M', 'ROUTINE', at('10:00'));
    await register(h, 'M', 'ROUTINE', at('10:01'));
    await callNext(ctx(h.m1, at('10:05')));
    await expect(callNext(ctx(h.m1, at('10:06')))).rejects.toMatchObject({
      status: 409,
      code: 'DOCTOR_HAS_ACTIVE_PATIENT',
    });
  });

  it('E6: both lanes empty → "No patients waiting", doctor stays AVAILABLE', async () => {
    const r = await callNext(ctx(h.m1, at('10:00')));
    expect(r).toEqual({ called: null, message: 'No patients waiting' });
    expect((await rosterRow(h.m1))?.status).toBe('AVAILABLE');
  });

  it('E9: a doctor on BREAK cannot call; the queue stays intact; estimates are PAUSED when all are on break', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('10:00'));
    await setStatus(h.m1, 'BREAK');
    await expect(callNext(ctx(h.m1, at('10:05')))).rejects.toMatchObject({
      code: 'DOCTOR_NOT_AVAILABLE',
    });
    expect((await Visit.findById(v._id))?.status).toBe('WAITING');
    await setStatus(h.m2, 'BREAK');
    expect((await getWaitEstimate(v._id, at('10:05')))?.estimate).toEqual({ kind: 'PAUSED' });
  });

  it('a doctor not on today’s roster cannot call', async () => {
    await expect(callNext(ctx(h.o1, at('10:00')))).rejects.toMatchObject({ code: 'NOT_ON_ROSTER' });
  });

  it('3:1 interleave end-to-end, newSinceReview stored on the Roster', async () => {
    for (let i = 0; i < 6; i++) await register(h, 'M', 'ROUTINE', at(`10:0${i}`));
    await reviewWaiting(at('10:10'), h.m2); // reserved for m2, who does the calling
    const picks: string[] = [];
    for (let i = 0; i < 5; i++) picks.push((await callAndFinish(h.m2, at('10:20')))!);
    expect(picks.map((p) => (p.startsWith('MR') ? 'R' : 'N'))).toEqual(['N', 'N', 'N', 'R', 'N']);
    // Setup used callSpecific (doesn't count); after N N N R N the counter is 1.
    expect((await rosterRow(h.m2))?.newSinceReview).toBe(1);
  });

  it('E5: empty New lane takes a waiting review regardless of the interleave count', async () => {
    const r = await reviewWaiting(at('11:00'));
    const res = await callNext(ctx(h.m1, at('11:01')));
    expect(res.called?._id.equals(r._id)).toBe(true);
    expect(res.called?.lane).toBe('REVIEW');
  });
});

describe('Review reservation — §7.3', () => {
  it('reserved 30 min for the preferred doctor, then open to the dept', async () => {
    const r = await reviewWaiting(at('11:00'));
    expect(r.reviewReservedUntil).toEqual(at('11:30'));
    await setStatus(h.m1, 'BREAK'); // still rostered → reservation holds
    expect((await callNext(ctx(h.m2, at('11:29')))).called).toBeNull();
    const res = await callNext(ctx(h.m2, at('11:30')));
    expect(res.called?._id.equals(r._id)).toBe(true);
  });

  it('E7: preferred doctor not on the roster at check-in → no reservation, straight to the dept pool', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('09:00'));
    await callSpecific(ctx(h.m1, at('09:10')), v._id, 'setup review');
    await startConsult(ctx(h.m1, at('09:11')), v._id);
    await orderTests(ctx(h.m1, at('09:15')), v._id, [
      { testKey: 'CBC', category: 'LAB', locationCode: 'L-1' },
    ]);
    await TestOrder.updateMany({ visitId: v._id }, { $set: { status: 'COMPLETED' } });
    await markReportsReady(v._id);
    // Next day: m1 is not rostered; m2 is.
    const next = '2026-11-17';
    await roster(next, h.m2, '102');
    const r = await checkInReview(ctx(staff, at('10:00', next)), v._id);
    expect(r.reviewReservedUntil).toBeUndefined();
    expect(r.reviewToken).toBe('MR-001');
    const res = await callNext(ctx(h.m2, at('10:01', next)));
    expect(res.called?._id.equals(v._id)).toBe(true);
  });

  it('E8: preferred doctor goes OFF_DUTY mid-reservation → released immediately', async () => {
    const r = await reviewWaiting(at('11:00'));
    expect((await callNext(ctx(h.m2, at('11:05')))).called).toBeNull();
    await setStatus(h.m1, 'OFF_DUTY');
    const res = await callNext(ctx(h.m2, at('11:06')));
    expect(res.called?._id.equals(r._id)).toBe(true);
  });
});

describe('Atomic claim — §7.5, E4', () => {
  it('simultaneous claims on one visit: exactly one wins', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('10:00'));
    const claims = await Promise.all(
      Array.from({ length: 8 }, () =>
        claimWaitingVisit(v._id, {
          doctorId: new Types.ObjectId(),
          roomCode: '101',
          now: at('10:05'),
        }),
      ),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it('two doctors call next at the same time: never the same visit; the loser gets the next candidate', async () => {
    await register(h, 'M', 'ROUTINE', at('10:00'));
    await register(h, 'M', 'ROUTINE', at('10:01'));
    const [a, b] = await Promise.all([
      callNext(ctx(h.m1, at('10:05'))),
      callNext(ctx(h.m2, at('10:05'))),
    ]);
    expect(a.called && b.called).toBeTruthy();
    expect(a.called!._id.equals(b.called!._id)).toBe(false);
    expect(await Visit.countDocuments({ status: 'CALLED' })).toBe(2);
  });

  it('two doctors, one patient: one gets it, the other sees "No patients waiting"', async () => {
    await register(h, 'M', 'ROUTINE', at('10:00'));
    const res = await Promise.all([
      callNext(ctx(h.m1, at('10:05'))),
      callNext(ctx(h.m2, at('10:05'))),
    ]);
    expect(res.filter((r) => r.called)).toHaveLength(1);
    expect(res.filter((r) => !r.called)).toHaveLength(1);
    const loser = res[0]!.called ? h.m2 : h.m1;
    expect((await rosterRow(loser))?.status).toBe('AVAILABLE');
  });

  it('same doctor double-clicks: only one patient is called', async () => {
    await register(h, 'M', 'ROUTINE', at('10:00'));
    await register(h, 'M', 'ROUTINE', at('10:01'));
    const res = await Promise.allSettled([
      callNext(ctx(h.m1, at('10:05'))),
      callNext(ctx(h.m1, at('10:05'))),
    ]);
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await Visit.countDocuments({ status: 'CALLED' })).toBe(1);
  });
});

describe('callSpecific — §7.5', () => {
  it('needs a reason of at least 5 characters', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('10:00'));
    await expect(callSpecific(ctx(h.m1, at('10:01')), v._id, ' ab ')).rejects.toMatchObject({
      status: 400,
    });
  });

  it('is audited with the reason and leaves newSinceReview unchanged', async () => {
    await register(h, 'M', 'URGENT', at('10:00'));
    const v = await register(h, 'M', 'ROUTINE', at('10:01'));
    await callSpecific(ctx(h.m1, at('10:02')), v._id, 'elderly, cannot wait standing');
    expect((await Visit.findById(v._id))?.status).toBe('CALLED');
    expect((await rosterRow(h.m1))?.newSinceReview).toBe(0);
    const log = await AuditLog.findOne({ action: 'CALL_SPECIFIC' }).lean();
    expect(log?.reason).toBe('elderly, cannot wait standing');
  });

  it('may take a review reserved for another doctor (approved Q6)', async () => {
    const r = await reviewWaiting(at('11:00'));
    const res = await callSpecific(ctx(h.m2, at('11:01')), r._id, 'patient asked for me');
    expect(res.called.doctorId?.equals(h.m2.doctorId)).toBe(true);
  });

  it('cannot call a patient of another department', async () => {
    const v = await register(h, 'N', 'ROUTINE', at('10:00'));
    await expect(callSpecific(ctx(h.m1, at('10:01')), v._id, 'wrong dept')).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('Rejoin slot across real claims — §7.4', () => {
  it('rejoined patient is called after the next 2 patients', async () => {
    const x = await register(h, 'M', 'ROUTINE', at('10:00'));
    await callSpecific(ctx(h.m1, at('10:01')), x._id, 'first patient');
    await markNotHere(ctx(h.m1, at('10:04')), x._id);
    for (let i = 0; i < 4; i++) await register(h, 'M', 'URGENT', at(`10:1${i}`));
    await rejoin(ctx(staff, at('10:14')), x._id);
    const order: string[] = [];
    for (let i = 0; i < 4; i++) order.push((await callAndFinish(h.m1, at('10:15')))!);
    // Urgent patients score higher than x (Routine, 15 min) → x's natural place is last, so the slot decides.
    expect(order).toEqual(['M-002', 'M-003', 'M-001', 'M-004']);
  });
});
