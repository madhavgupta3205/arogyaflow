import { beforeEach, describe, expect, it } from 'vitest';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import {
  NEXT_DATE,
  at,
  ctx,
  register,
  roster,
  rosterRow,
  setupHospital,
  staff,
  sys,
  useRecordedEvents,
  type Hospital,
} from '../../test/visitFixtures.js';
import { socketRooms } from '../../socket/events.js';
import { callNext, callSpecific, startConsult } from './call.js';
import { orderTests } from './consult.js';
import { closeDay } from './dayEnd.js';
import { markNotHere } from './missed.js';
import { checkInReview, markReportsReady } from './reviews.js';

useMemoryMongo();
const events = useRecordedEvents();
let h: Hospital;
beforeEach(async () => {
  h = await setupHospital();
});

const SUGAR = { testKey: 'SUGAR', category: 'LAB' as const, locationCode: 'L-1' };
const get = (id: unknown) => Visit.findById(id).lean();

/** A REPORTS_READY visit (ordered by m1 at 09:xx), checked in to the Review lane at `checkIn`. */
async function reviewWaiting(checkIn: string) {
  const v = await register(h, 'M', 'ROUTINE', at('09:00'));
  await callSpecific(ctx(h.m1, at('09:01')), v._id, 'test setup');
  await startConsult(ctx(h.m1, at('09:02')), v._id);
  await orderTests(ctx(h.m1, at('09:05')), v._id, [SUGAR]);
  await TestOrder.updateMany({ visitId: v._id }, { $set: { status: 'COMPLETED' } });
  await markReportsReady(v._id);
  return checkInReview(ctx(staff, at(checkIn)), v._id);
}

describe('closeDay — T16 / §21 E24', () => {
  it('refuses to run before OPD close time (Settings opdCloseTime 16:00)', async () => {
    await expect(closeDay(sys(at('15:59')), '2026-11-16')).rejects.toMatchObject({
      code: 'OPD_STILL_OPEN',
    });
  });

  it('E24a: NEW-lane WAITING and CALLED → COMPLETED / NOT_SEEN_DAY_END; the calling doctor is freed', async () => {
    const waiting = await register(h, 'M', 'ROUTINE', at('15:00'));
    const called = await register(h, 'N', 'ROUTINE', at('15:01'));
    await callNext(ctx(h.n1, at('15:55')));
    expect((await rosterRow(h.n1))?.status).toBe('BUSY');

    const r = await closeDay(sys(at('16:00')), '2026-11-16');
    expect(r.notSeen).toBe(2);
    expect(await get(waiting._id)).toMatchObject({
      status: 'COMPLETED',
      outcome: 'NOT_SEEN_DAY_END',
    });
    expect(await get(called._id)).toMatchObject({
      status: 'COMPLETED',
      outcome: 'NOT_SEEN_DAY_END',
    });
    expect((await rosterRow(h.n1))?.status).toBe('AVAILABLE');
  });

  it('E24b: REVIEW-lane WAITING and CALLED → REPORTS_READY, validity kept, reservation cleared; can check in next day', async () => {
    const w = await reviewWaiting('15:30');
    const c = await reviewWaiting('15:31');
    expect(w.reviewReservedUntil).toBeDefined();
    await callSpecific(ctx(h.m2, at('15:50')), c._id, 'review before close');

    events.length = 0;
    const r = await closeDay(sys(at('16:05')), '2026-11-16');
    expect(r.reviewsBackToReady).toBe(2);
    // The called review's doctor hears visit:changed although T16 unsets doctorId.
    const calledPublicId = (await get(c._id))!.publicId;
    const changed = events.find(
      (e) => e.event === 'visit:changed' && e.payload.publicId === calledPublicId,
    );
    expect(changed?.rooms).toContain(socketRooms.doctor(h.m2.doctorId.toString()));
    for (const before of [w, c]) {
      const after = (await get(before._id))!;
      expect(after.status).toBe('REPORTS_READY');
      expect(after.outcome).toBeUndefined();
      expect(after.reviewValidUntil).toEqual(before.reviewValidUntil);
      expect(after.reviewReservedUntil).toBeUndefined();
      expect(after.doctorId).toBeUndefined();
    }
    expect((await rosterRow(h.m2))?.status).toBe('AVAILABLE');

    await roster(NEXT_DATE, h.m1, '101');
    const again = await checkInReview(ctx(staff, at('09:30', NEXT_DATE)), w._id);
    expect(again).toMatchObject({ status: 'WAITING', lane: 'REVIEW', reviewToken: 'MR-001' });
  });

  it('E24c: MISSED → COMPLETED / NO_SHOW', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('15:40'));
    await callNext(ctx(h.m1, at('15:41')));
    await markNotHere(ctx(h.m1, at('15:45')), v._id);
    const r = await closeDay(sys(at('16:00')), '2026-11-16');
    expect(r.noShow).toBe(1);
    expect(await get(v._id)).toMatchObject({ status: 'COMPLETED', outcome: 'NO_SHOW' });
  });

  it('only closes visits of `date`: run next morning, day 2 patients survive; day 1 roster freed', async () => {
    // Day 1: m1 calls A and never finishes; B is left waiting.
    const a = await register(h, 'M', 'ROUTINE', at('15:00'));
    const b = await register(h, 'M', 'ROUTINE', at('15:10'));
    await callSpecific(ctx(h.m1, at('15:30')), a._id, 'last of the day');
    expect((await rosterRow(h.m1))?.status).toBe('BUSY');

    // Day 2 (closeDay for day 1 has not run yet).
    await roster(NEXT_DATE, h.m2, '102');
    await roster(NEXT_DATE, h.n1, '301');
    const waiting = await register(h, 'M', 'ROUTINE', at('10:00', NEXT_DATE));
    const missed = await register(h, 'M', 'ROUTINE', at('09:40', NEXT_DATE));
    await callSpecific(ctx(h.m2, at('09:50', NEXT_DATE)), missed._id, 'day two call');
    await markNotHere(ctx(h.m2, at('09:55', NEXT_DATE)), missed._id);
    const called = await register(h, 'N', 'ROUTINE', at('09:45', NEXT_DATE));
    await callSpecific(ctx(h.n1, at('10:01', NEXT_DATE)), called._id, 'day two call');

    const r = await closeDay(sys(at('10:05', NEXT_DATE)), '2026-11-16');
    expect(r).toEqual({ notSeen: 2, reviewsBackToReady: 0, noShow: 0 });
    expect(await get(a._id)).toMatchObject({ status: 'COMPLETED', outcome: 'NOT_SEEN_DAY_END' });
    expect(await get(b._id)).toMatchObject({ status: 'COMPLETED', outcome: 'NOT_SEEN_DAY_END' });
    expect((await get(waiting._id))?.status).toBe('WAITING');
    expect((await get(missed._id))?.status).toBe('MISSED');
    expect((await get(called._id))?.status).toBe('CALLED');
    expect((await rosterRow(h.m1))?.status).toBe('AVAILABLE'); // day 1 row freed
    expect((await rosterRow(h.n1, NEXT_DATE))?.status).toBe('BUSY'); // day 2 untouched
  });

  it('E24d: TESTS_PENDING and IN_CONSULT are untouched', async () => {
    const pending = await register(h, 'M', 'ROUTINE', at('14:00'));
    await callSpecific(ctx(h.m1, at('14:01')), pending._id, 'test setup');
    await startConsult(ctx(h.m1, at('14:02')), pending._id);
    await orderTests(ctx(h.m1, at('14:05')), pending._id, [SUGAR]);

    const consult = await register(h, 'M', 'ROUTINE', at('15:00'));
    await callSpecific(ctx(h.m2, at('15:50')), consult._id, 'last patient');
    await startConsult(ctx(h.m2, at('15:51')), consult._id);

    const r = await closeDay(sys(at('16:00')), '2026-11-16');
    expect(r).toEqual({ notSeen: 0, reviewsBackToReady: 0, noShow: 0 });
    expect((await get(pending._id))?.status).toBe('TESTS_PENDING');
    expect((await get(consult._id))?.status).toBe('IN_CONSULT');
    expect((await rosterRow(h.m2))?.status).toBe('BUSY');
  });
});
