// PRD §19.2 Reset: only simulated data goes; seeded/real data, files and tokens stay.
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditLog } from '../../models/AuditLog.js';
import { Counter } from '../../models/Counter.js';
import { Patient } from '../../models/Patient.js';
import { Roster } from '../../models/Roster.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { setupApiHospital, useTempUploads, type ApiHospital } from '../../test/apiFixtures.js';
import { useFakeFusion } from '../../test/fusionFixtures.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import { DATE, at, ctx, register, rosterRow, staff, triage } from '../../test/visitFixtures.js';
import { registerVisit } from '../visits/register.js';
import { checkInReview, markReportsReady } from '../visits/reviews.js';
import { settleFusion } from '../fusion/index.js';
import { callNext, callSpecific } from '../visits/call.js';
import { orderTests } from '../visits/consult.js';
import { startConsult } from '../visits/call.js';
import { DEFAULT_DEMO_CONFIG } from './config.js';
import { DemoEngine } from './engine.js';
import { counterTargets, resetSimulated, tokenSeq } from './reset.js';
import { seededRng } from './rng.js';

useMemoryMongo();
const uploads = useTempUploads();
useFakeFusion();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

describe('token helpers', { timeout: 30_000 }, () => {
  it('tokenSeq and counterTargets keep the highest real token per (dept, lane)', () => {
    expect(tokenSeq('M-031')).toBe(31);
    expect(tokenSeq('NR-002')).toBe(2);
    expect(tokenSeq(null)).toBe(0);
    const t = counterTargets(DATE, [
      { deptCode: 'M', lane: 'NEW', token: 'M-004' },
      { deptCode: 'M', lane: 'NEW', token: 'M-002' },
      { deptCode: 'N', lane: 'REVIEW', token: 'NR-001' },
    ]);
    expect(Object.fromEntries(t)).toEqual({ [`${DATE}:M:NEW`]: 4, [`${DATE}:N:REVIEW`]: 1 });
  });
});

describe('resetSimulated (§19.2 Reset)', { timeout: 30_000 }, () => {
  it('deletes every simulated record and folder; real records, files, tokens and doctors stay', async () => {
    // Real: a patient registered at 09:00 (M-001), called and in consult with m1, one order
    // and its upload folder.
    const real = await register(h, 'M', 'ROUTINE', at('09:00'));
    await callNext(ctx(h.m1, at('09:05')));
    await startConsult(ctx(h.m1, at('09:06')), real._id);
    const { orders } = await orderTests(ctx(h.m1, at('09:10')), real._id, [
      { testKey: 'CBC', category: 'LAB', locationCode: 'L-1' },
    ]);
    const realDir = path.join(uploads(), real._id.toString());
    await mkdir(realDir, { recursive: true });
    await writeFile(path.join(realDir, 'keep.pdf'), '%PDF-1.4');
    const before = {
      visits: await Visit.countDocuments(),
      patients: await Patient.countDocuments(),
      orders: await TestOrder.countDocuments(),
      audit: await AuditLog.countDocuments(),
    };

    // Simulated: preload, then bots run for a while with every consult ordering tests.
    let clock = at('10:00');
    const e = new DemoEngine({
      now: () => clock,
      isHumanDriven: () => false,
      rng: seededRng(1),
      schedule: () => () => {},
      rates: { orderTests: 1, notHere: 0 },
    });
    const config = {
      ...DEFAULT_DEMO_CONFIG,
      realTriage: false,
      redFlagPct: 0,
      deptMix: { M: 50, O: 0, N: 50 },
      arrivalIntervalSec: 600,
    };
    await e.preloadMorning(config, 6);
    await e.start(config);
    for (let i = 0; i < 90; i++) {
      clock = new Date(clock.getTime() + 2000);
      await e.tick(clock);
      await settleFusion();
    }
    e.halt();
    const simVisits = await Visit.find({ isSimulated: true }, { _id: 1 }).lean();
    expect(simVisits.length).toBe(6);
    expect(
      await TestOrder.countDocuments({ isSimulated: true, status: 'COMPLETED' }),
    ).toBeGreaterThan(0);
    const simDirs = simVisits
      .map((v) => path.join(uploads(), v._id.toString()))
      .filter((d) => existsSync(d));
    expect(simDirs.length).toBeGreaterThan(0);
    const busySim = await Visit.findOne({
      isSimulated: true,
      status: { $in: ['CALLED', 'IN_CONSULT'] },
    }).lean();
    expect(busySim).not.toBeNull();

    const result = await resetSimulated(clock);

    expect(result.visits).toBe(6);
    expect(result.patients).toBe(6);
    expect(await Visit.countDocuments({ isSimulated: true })).toBe(0);
    expect(await Patient.countDocuments({ isSimulated: true })).toBe(0);
    expect(await TestOrder.countDocuments({ isSimulated: true })).toBe(0);
    expect(await AuditLog.countDocuments({ isSimulated: true })).toBe(0);
    expect({
      visits: await Visit.countDocuments(),
      patients: await Patient.countDocuments(),
      orders: await TestOrder.countDocuments(),
      audit: await AuditLog.countDocuments(),
    }).toEqual(before);
    expect(await TestOrder.exists({ visitId: real._id, testKey: orders[0]!.testKey })).toBeTruthy();
    for (const d of simDirs) expect(existsSync(d)).toBe(false);
    expect(existsSync(path.join(realDir, 'keep.pdf'))).toBe(true);

    // The doctor who had a simulated patient is free again; counters reset (approved Q5).
    expect((await Roster.findOne({ doctorId: busySim!.doctorId }).lean())?.status).toBe(
      'AVAILABLE',
    );
    expect(await Roster.countDocuments({ newSinceReview: { $ne: 0 } })).toBe(0);
    expect((await Counter.findById(`${DATE}:M:NEW`).lean())?.seq).toBe(1);
    expect(await Counter.findById(`${DATE}:N:NEW`).lean()).toBeNull();
    expect(await Counter.findById(`${DATE}:N:REVIEW`).lean()).toBeNull();

    // The next real patient continues after the real token, never reusing a printed one.
    const next = await register(h, 'M', 'ROUTINE', at('10:30'));
    expect(next.token).toBe('M-002');
  });

  it('with no real visit today every counter of today is removed (next token M-001)', async () => {
    let clock = at('10:00');
    const e = new DemoEngine({
      now: () => clock,
      isHumanDriven: () => false,
      rng: seededRng(2),
      schedule: () => () => {},
    });
    await e.preloadMorning({ ...DEFAULT_DEMO_CONFIG, realTriage: false }, 5);
    clock = at('10:05');
    await resetSimulated(clock);
    expect(await Counter.countDocuments({ _id: { $regex: `^${DATE}:` } })).toBe(0);
    expect((await register(h, 'M', 'ROUTINE', at('10:10'))).token).toBe('M-001');
  });
});

/** A simulated NEW-lane visit registered at `when` (as the bot desk would). */
function registerSim(when: Date, dept: 'M' | 'N' = 'M') {
  return registerVisit(ctx(staff, when), {
    patientId: h.patientId,
    deptCode: dept,
    band: 'ROUTINE',
    triage: triage('ROUTINE'),
    isSimulated: true,
  });
}

describe('Reset racing real work (Prompt 13 review)', { timeout: 30_000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a real registration racing Reset never gets a duplicate token', async () => {
    await register(h, 'M', 'ROUTINE', at('09:00')); // real M-001
    for (const t of ['09:01', '09:02', '09:03', '09:04']) await registerSim(at(t)); // M-002..005

    // A real patient is registered after Reset read the real tokens (M-001) but before it
    // puts the counter back: it takes M-006 from the counter at 5.
    const setCounter = Counter.updateOne.bind(Counter);
    let raced: Awaited<ReturnType<typeof register>> | undefined;
    vi.spyOn(Counter, 'updateOne').mockImplementation((async (...args: unknown[]) => {
      if (!raced && (args[0] as { _id?: string })._id === `${DATE}:M:NEW`) {
        raced = await register(h, 'M', 'ROUTINE', at('10:00'));
      }
      return (setCounter as (...a: unknown[]) => unknown)(...args);
    }) as never);

    const result = await resetSimulated(at('10:00'));
    expect(raced?.token).toBe('M-006');
    expect(result.counters[`${DATE}:M:NEW`]).toBe(6);
    vi.restoreAllMocks();

    for (let i = 0; i < 6; i++) await register(h, 'M', 'ROUTINE', at('10:05'));
    const tokens = (await Visit.find({ date: DATE, deptCode: 'M' }, { token: 1 }).lean()).map(
      (v) => v.token,
    );
    expect(tokens).toHaveLength(8);
    expect(new Set(tokens).size).toBe(8);
    expect(tokens.sort().at(-1)).toBe('M-012');
  });

  it('the unique token indexes refuse a second copy of a token on one day', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('09:00'));
    const copy = { ...v, _id: undefined, publicId: 'copy-00001' };
    await expect(Visit.create(copy)).rejects.toMatchObject({ code: 11000 });
    // The same token on another day is fine.
    await expect(
      Visit.create({ ...copy, date: '2026-11-17', publicId: 'copy-00002' }),
    ).resolves.toBeTruthy();
    // Review tokens are unique per check-in day (reviewDate), not per registration date.
    await Visit.updateOne(
      { _id: v._id },
      { $set: { lane: 'REVIEW', reviewToken: 'MR-001', reviewDate: '2026-11-18' } },
    );
    const other = await register(h, 'M', 'ROUTINE', at('09:10'));
    await expect(
      Visit.updateOne(
        { _id: other._id },
        { $set: { lane: 'REVIEW', reviewToken: 'MR-001', reviewDate: '2026-11-18' } },
      ),
    ).rejects.toMatchObject({ code: 11000 });
    await expect(
      Visit.updateOne(
        { _id: other._id },
        { $set: { lane: 'REVIEW', reviewToken: 'MR-001', reviewDate: '2026-11-19' } },
      ),
    ).resolves.toMatchObject({ modifiedCount: 1 });
  });

  it('a counter put back below a stored token: registration and check-in retry on the next value', async () => {
    for (const t of ['09:00', '09:01', '09:02']) await register(h, 'M', 'ROUTINE', at(t));
    await Counter.updateOne({ _id: `${DATE}:M:NEW` }, { $set: { seq: 1 } });
    expect((await register(h, 'M', 'ROUTINE', at('09:10'))).token).toBe('M-004');

    // Two reviews checked in today; the REVIEW counter is then removed (back to 0).
    const reviews = [];
    for (const t of ['09:20', '09:30', '09:40']) {
      const v = await register(h, 'M', 'ROUTINE', at(t));
      await callSpecific(ctx(h.m1, at(t)), v._id, 'test setup');
      await startConsult(ctx(h.m1, at(t)), v._id);
      await orderTests(ctx(h.m1, at(t)), v._id, [
        { testKey: 'CBC', category: 'LAB', locationCode: 'L-1' },
      ]);
      await TestOrder.updateMany({ visitId: v._id }, { $set: { status: 'COMPLETED' } });
      reviews.push((await markReportsReady(v._id))!);
    }
    expect((await checkInReview(ctx(staff, at('11:00')), reviews[0]!._id)).reviewToken).toBe(
      'MR-001',
    );
    expect((await checkInReview(ctx(staff, at('11:01')), reviews[1]!._id)).reviewToken).toBe(
      'MR-002',
    );
    await Counter.deleteOne({ _id: `${DATE}:M:REVIEW` });
    const third = await checkInReview(ctx(staff, at('11:02')), reviews[2]!._id);
    expect(third).toMatchObject({ reviewToken: 'MR-003', reviewDate: DATE, status: 'WAITING' });
  });

  it('a doctor who called a simulated patient during Reset ends up AVAILABLE', async () => {
    const real = await register(h, 'M', 'ROUTINE', at('09:00'));
    await callNext(ctx(h.m2, at('09:05'))); // m2 is busy with a real patient: stays BUSY
    await registerSim(at('09:10'));
    // After Reset listed the simulated visits, m1 calls the simulated patient; then the
    // delete removes it.
    const deleteMany = Visit.deleteMany.bind(Visit);
    let called = false;
    vi.spyOn(Visit, 'deleteMany').mockImplementation((async (...args: unknown[]) => {
      if (!called) {
        called = true;
        const r = await callNext(ctx(h.m1, at('10:00')));
        expect(r.called?.isSimulated).toBe(true);
        expect((await rosterRow(h.m1))?.status).toBe('BUSY');
      }
      return (deleteMany as (...a: unknown[]) => unknown)(...args);
    }) as never);

    const result = await resetSimulated(at('10:00'));
    expect(called).toBe(true);
    expect(result.visits).toBe(1);
    expect((await rosterRow(h.m1))?.status).toBe('AVAILABLE');
    expect(result.doctorsFreed).toBe(1);
    expect((await rosterRow(h.m2))?.status).toBe('BUSY');
    expect((await Visit.findById(real._id).lean())?.status).toBe('CALLED');
  });
});
