import { beforeEach, describe, expect, it } from 'vitest';
import { Roster } from '../../models/Roster.js';
import { Visit } from '../../models/Visit.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import {
  DATE,
  NEXT_DATE,
  at,
  register,
  setupHospital,
  sys,
  useRecordedEvents,
  type Hospital,
} from '../../test/visitFixtures.js';
import { closeDay } from '../visits/dayEnd.js';
import { pastDatesToClose } from './catchUp.js';
import { runHousekeeping, startHousekeeping } from './housekeeping.js';

describe('pastDatesToClose (E29, pure)', () => {
  it('past dates only, never today; MISSED by missedAt; sorted, unique', () => {
    const today = '2026-11-17';
    expect(
      pastDatesToClose(
        [
          { status: 'WAITING', arrivalAt: at('10:00', '2026-11-16') },
          { status: 'CALLED', arrivalAt: at('23:30', '2026-11-15') },
          { status: 'WAITING', arrivalAt: at('09:00', today) },
          // arrived yesterday, missed today → judged by missedAt → today → skipped
          { status: 'MISSED', arrivalAt: at('10:00', '2026-11-16'), missedAt: at('00:10', today) },
          {
            status: 'MISSED',
            arrivalAt: at('10:00', '2026-11-14'),
            missedAt: at('11:00', '2026-11-14'),
          },
          { status: 'WAITING', arrivalAt: at('11:00', '2026-11-16') },
        ],
        today,
      ),
    ).toEqual(['2026-11-14', '2026-11-15', '2026-11-16']);
    expect(pastDatesToClose([{ status: 'WAITING', arrivalAt: at('09:00', today) }], today)).toEqual(
      [],
    );
  });
});

describe('runHousekeeping (§18 every 60 s)', () => {
  useMemoryMongo();
  const events = useRecordedEvents();
  let h: Hospital;
  beforeEach(async () => {
    h = await setupHospital();
  });

  const status = async (id: unknown) => Visit.findById(id).lean();

  it('before close: T7, T13 and reservation expiry; waiting patients untouched', async () => {
    const waiting = await register(h, 'M', 'ROUTINE', at('10:00'));
    const missed = await register(h, 'M', 'ROUTINE', at('10:00'));
    await Visit.updateOne(
      { _id: missed._id },
      { $set: { status: 'MISSED', missedAt: at('10:30') } },
    );
    const tests = await register(h, 'M', 'ROUTINE', at('09:30'));
    await Visit.updateOne(
      { _id: tests._id },
      { $set: { status: 'TESTS_PENDING', reviewValidUntil: at('11:00') } },
    );
    const review = await register(h, 'M', 'ROUTINE', at('09:40'));
    await Visit.updateOne(
      { _id: review._id },
      {
        $set: {
          lane: 'REVIEW',
          preferredDoctorId: h.m1.doctorId,
          reviewReservedUntil: at('11:30'),
        },
      },
    );
    events.length = 0;

    const r = await runHousekeeping(at('12:00'));
    expect(r).toMatchObject({
      expiredMissed: 1,
      expiredReviews: 1,
      expiredReservations: 1,
      dayEnd: null,
      errors: [],
    });
    expect(r.caughtUp).toEqual({});
    expect(await status(waiting._id)).toMatchObject({ status: 'WAITING' });
    expect(await status(missed._id)).toMatchObject({ status: 'COMPLETED', outcome: 'NO_SHOW' });
    expect(await status(tests._id)).toMatchObject({ status: 'COMPLETED', outcome: 'EXPIRED' });
    const rv = await status(review._id);
    expect(rv!.status).toBe('WAITING');
    expect(rv!.reviewReservedUntil).toBeUndefined();
    expect(events.filter((e) => e.event === 'queue:changed').length).toBeGreaterThan(0);

    // A missed patient still inside the 30-min window is left alone.
    const fresh = await register(h, 'M', 'ROUTINE', at('11:50'));
    await Visit.updateOne(
      { _id: fresh._id },
      { $set: { status: 'MISSED', missedAt: at('11:55') } },
    );
    expect((await runHousekeeping(at('12:10'))).expiredMissed).toBe(0);
  });

  it('after close: T16 for arrivals before close only (E24)', async () => {
    const before = await register(h, 'M', 'ROUTINE', at('15:00'));
    const after = await register(h, 'M', 'ROUTINE', at('16:02'));
    const r = await runHousekeeping(at('16:05'));
    expect(r.dayEnd).toEqual({ notSeen: 1, reviewsBackToReady: 0, noShow: 0 });
    expect(await status(before._id)).toMatchObject({
      status: 'COMPLETED',
      outcome: 'NOT_SEEN_DAY_END',
    });
    expect(await status(after._id)).toMatchObject({ status: 'WAITING' });
    // idempotent
    expect((await runHousekeeping(at('16:06'))).dayEnd).toEqual({
      notSeen: 0,
      reviewsBackToReady: 0,
      noShow: 0,
    });
  });

  it('E29 catch-up: closes the whole missed past day, never today; roster not re-seeded', async () => {
    const morning = await register(h, 'M', 'URGENT', at('10:00'));
    const evening = await register(h, 'M', 'ROUTINE', at('17:00')); // after yesterday's close
    const review = await register(h, 'N', 'ROUTINE', at('11:00'));
    await Visit.updateOne({ _id: review._id }, { $set: { lane: 'REVIEW', reviewToken: 'NR-001' } });
    const missed = await register(h, 'M', 'ROUTINE', at('12:00'));
    await Visit.updateOne(
      { _id: missed._id },
      { $set: { status: 'MISSED', missedAt: at('12:30') } },
    );
    await Roster.create({ date: NEXT_DATE, doctorId: h.m1.doctorId, roomCode: '101' });
    // Server was down from yesterday 15:00 until today 09:05.
    const today = await register(h, 'M', 'ROUTINE', at('09:00', NEXT_DATE));

    const r = await runHousekeeping(at('09:05', NEXT_DATE));
    expect(r.errors).toEqual([]);
    expect(r.caughtUp).toEqual({ [DATE]: { notSeen: 2, reviewsBackToReady: 1, noShow: 1 } });
    expect(r.dayEnd).toBeNull(); // today's OPD is still open
    expect(r.rosterCreated).toBe(0);
    expect(await Roster.countDocuments({ date: NEXT_DATE })).toBe(1);
    expect(await status(morning._id)).toMatchObject({ outcome: 'NOT_SEEN_DAY_END' });
    expect(await status(evening._id)).toMatchObject({ outcome: 'NOT_SEEN_DAY_END' });
    expect(await status(review._id)).toMatchObject({ status: 'REPORTS_READY' });
    expect(await status(missed._id)).toMatchObject({ outcome: 'NO_SHOW' });
    expect(await status(today._id)).toMatchObject({ status: 'WAITING' });
  });

  it('a CALLED patient left over from a past day frees that day’s doctor', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('15:30'));
    await Visit.updateOne(
      { _id: v._id },
      {
        $set: { status: 'CALLED', doctorId: h.m1.doctorId, roomCode: '101', calledAt: at('15:50') },
      },
    );
    await Roster.updateOne({ date: DATE, doctorId: h.m1.doctorId }, { $set: { status: 'BUSY' } });
    await runHousekeeping(at('08:00', NEXT_DATE));
    expect((await Roster.findOne({ date: DATE, doctorId: h.m1.doctorId }).lean())!.status).toBe(
      'AVAILABLE',
    );
  });

  it('closeDay refuses a cutoff in the future', async () => {
    await expect(closeDay(sys(at('16:30')), DATE, { cutoff: at('23:59') })).rejects.toMatchObject({
      code: 'CUTOFF_IN_FUTURE',
    });
  });

  it('startHousekeeping runs a tick immediately (restart catch-up) and stops', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('10:00'));
    const logs: string[] = [];
    const stop = startHousekeeping({
      intervalMs: 60_000,
      now: () => at('09:00', NEXT_DATE),
      log: (m) => logs.push(m),
    });
    await expect
      .poll(async () => (await status(v._id))?.status, { timeout: 3000 })
      .toBe('COMPLETED');
    stop();
    expect(logs.some((l) => l.startsWith('housekeeping:'))).toBe(true);
  });
});
