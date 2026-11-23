// PRD §19.2 Reset: only simulated data goes; seeded/real data, files and tokens stay.
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../../models/AuditLog.js';
import { Counter } from '../../models/Counter.js';
import { Patient } from '../../models/Patient.js';
import { Roster } from '../../models/Roster.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { setupApiHospital, useTempUploads, type ApiHospital } from '../../test/apiFixtures.js';
import { useFakeFusion } from '../../test/fusionFixtures.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import { DATE, at, ctx, register } from '../../test/visitFixtures.js';
import { settleFusion } from '../fusion/index.js';
import { callNext } from '../visits/call.js';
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
