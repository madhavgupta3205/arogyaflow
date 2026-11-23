// PRD §19 demo engine, driven with a fake clock (`engine.tick(now)`), a seeded rng, an
// in-memory Mongo, a fake fusion client and a temp dataset folder.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../../models/AuditLog.js';
import { Patient } from '../../models/Patient.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { setupApiHospital, useTempUploads, type ApiHospital } from '../../test/apiFixtures.js';
import { useFakeFusion } from '../../test/fusionFixtures.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import { at, ctx, register } from '../../test/visitFixtures.js';
import { settleFusion } from '../fusion/index.js';
import { getCaseHistory } from '../summary/index.js';
import { setTriageExtractor } from '../triage/llm.js';
import type { LlmExtractor } from '../triage/types.js';
import { callNext } from '../visits/call.js';
import { DEFAULT_DEMO_CONFIG, type DemoConfig } from './config.js';
import { DemoEngine } from './engine.js';
import { placeholderPng, setDatasetDir } from './files.js';
import type { BotRates } from './planner.js';
import { seededRng } from './rng.js';

useMemoryMongo();
useTempUploads();
const fusion = useFakeFusion();

let datasetDir = '';
let prevDataset = '';
beforeAll(async () => {
  datasetDir = await mkdtemp(path.join(tmpdir(), 'arogya-dataset-'));
  for (const kind of ['MRI', 'PET']) {
    await mkdir(path.join(datasetDir, kind));
    for (const [i, name] of ['p1.png', 'p2.png'].entries()) {
      await writeFile(
        path.join(datasetDir, kind, name),
        placeholderPng(kind === 'MRI' ? 60 + i : 160 + i),
      );
    }
  }
  prevDataset = setDatasetDir(datasetDir);
});
afterAll(async () => {
  setDatasetDir(prevDataset);
  await rm(datasetDir, { recursive: true, force: true });
});

let h: ApiHospital;
const human = new Set<string>();
let clock = at('10:00');
const engines: DemoEngine[] = [];

beforeEach(async () => {
  h = await setupApiHospital();
  human.clear();
  clock = at('10:00');
});
afterEach(() => {
  for (const e of engines.splice(0)) e.halt();
});

function makeEngine(rates?: BotRates, seed = 42): DemoEngine {
  const e = new DemoEngine({
    now: () => clock,
    isHumanDriven: (id) => human.has(id),
    rng: seededRng(seed),
    schedule: () => () => {},
    ...(rates ? { rates } : {}),
  });
  engines.push(e);
  return e;
}

/** Advances the fake clock `seconds` in `step` s ticks, letting fusion finish each tick. */
async function run(e: DemoEngine, seconds: number, step = 1): Promise<void> {
  for (let t = 0; t < seconds; t += step) {
    clock = new Date(clock.getTime() + step * 1000);
    await e.tick(clock);
    await settleFusion();
  }
}

const cfg = (o: Partial<DemoConfig> = {}): DemoConfig => ({
  ...DEFAULT_DEMO_CONFIG,
  realTriage: false,
  ...o,
});

describe('DemoEngine arrivals (§19.2, §19.3)', { timeout: 30_000 }, () => {
  it('one simulated patient every arrivalIntervalSec, through registration (token, triage, slip)', async () => {
    const e = makeEngine();
    await e.start(cfg({ arrivalIntervalSec: 20, autoDoctors: false }));
    await run(e, 100);
    const visits = await Visit.find().sort({ arrivalAt: 1 }).lean();
    expect(visits.length).toBe(5);
    for (const v of visits) {
      expect(v.isSimulated).toBe(true);
      expect(v.triage.llmStatus).toBe('SKIPPED');
      if (v.outcome !== 'EMERGENCY') expect(v.token).toMatch(/^[MON]-\d{3}$/);
    }
    expect(await Patient.countDocuments({ isSimulated: true })).toBe(5);
    expect(e.errors).toEqual([]);
  });

  it('a 0% department gets no visits: preload and 5 minutes of arrivals (Medicine kept free)', async () => {
    const e = makeEngine();
    const c = cfg({ deptMix: { M: 0, O: 50, N: 50 }, arrivalIntervalSec: 5, redFlagPct: 10 });
    await e.preloadMorning(c);
    await e.start(c);
    await run(e, 300, 2);
    const byDept = await Visit.aggregate([{ $group: { _id: '$deptCode', n: { $sum: 1 } } }]);
    expect(byDept.find((d) => d._id === 'M')).toBeUndefined();
    expect(byDept.reduce((a, d) => a + d.n, 0)).toBeGreaterThan(90);
  });

  it('red flags: a red-flag complaint goes to Emergency; LLM-only flags on other complaints stay in OPD with a reason', async () => {
    const e = makeEngine();
    await e.start(cfg({ redFlagPct: 100, autoDoctors: false, arrivalIntervalSec: 5 }));
    await run(e, 30);
    const visits = await Visit.find().lean();
    expect(visits.length).toBe(6);
    expect(visits.every((v) => v.outcome === 'EMERGENCY' && v.isSimulated)).toBe(true);
    expect(await AuditLog.countDocuments({ action: 'REDIRECT_EMERGENCY', isSimulated: true })).toBe(
      6,
    );
    expect(e.activity.emergencies).toBe(6);

    // The LLM raises a red flag the complaint doesn't support → kept in OPD (§8.9).
    const restore = setTriageExtractor((async () => ({
      status: 'OK',
      raw: {},
      data: {
        symptoms: [],
        duration_days: null,
        severity: null,
        red_flags: ['POISONING'],
        language: 'en',
        summary_en: 'Cough',
      },
    })) as LlmExtractor);
    try {
      const e2 = makeEngine(undefined, 9);
      await e2.start(
        cfg({ realTriage: true, redFlagPct: 0, autoDoctors: false, arrivalIntervalSec: 5 }),
      );
      await run(e2, 5);
      const kept = await Visit.findOne({ outcome: { $ne: 'EMERGENCY' } }).lean();
      expect(kept?.status).toBe('WAITING');
      expect(kept?.band).toBe('URGENT');
      expect(await AuditLog.findOne({ action: 'RED_FLAG_OVERRIDDEN' }).lean()).toMatchObject({
        reason: 'Simulated: not an emergency on review',
        isSimulated: true,
      });
    } finally {
      restore();
    }
  });

  it('"Use real triage": OK and FAILED LLM results are stored with the signed preview; off → SKIPPED', async () => {
    let fail = false;
    const restore = setTriageExtractor((async () =>
      fail
        ? { status: 'FAILED', raw: 'boom' }
        : {
            status: 'OK',
            raw: {},
            data: {
              symptoms: [],
              duration_days: 2,
              severity: 'mild',
              red_flags: [],
              language: 'en',
              summary_en: 'Simulated complaint',
            },
          }) as LlmExtractor);
    try {
      const e = makeEngine();
      await e.start(
        cfg({ realTriage: true, redFlagPct: 0, autoDoctors: false, arrivalIntervalSec: 5 }),
      );
      await run(e, 5);
      fail = true;
      await run(e, 5);
      e.stop();
      await e.start(
        cfg({ realTriage: false, redFlagPct: 0, autoDoctors: false, arrivalIntervalSec: 5 }),
      );
      await run(e, 5);
      const statuses = (await Visit.find().sort({ arrivalAt: 1 }).lean()).map(
        (v) => v.triage.llmStatus,
      );
      expect(statuses).toEqual(['OK', 'FAILED', 'SKIPPED']);
      expect((await Visit.findOne({ 'triage.llmStatus': 'OK' }).lean())?.triage.summaryEn).toBe(
        'Simulated complaint',
      );
    } finally {
      restore();
    }
  });
});

describe('Preload morning (§19.2)', { timeout: 30_000 }, () => {
  it('~40 waiting patients, arrivals over the last 0–100 min, tokens in arrival order, the cap visible', async () => {
    const e = makeEngine();
    await e.preloadMorning(cfg());
    expect(e.preload).toMatchObject({ done: 40, total: 40, running: false });
    const visits = await Visit.find({ status: 'WAITING' }).sort({ arrivalAt: 1 }).lean();
    expect(visits.length).toBeGreaterThanOrEqual(37); // a red flag goes to Emergency
    const now = clock.getTime();
    for (const v of visits) {
      expect(now - v.arrivalAt.getTime()).toBeGreaterThanOrEqual(0);
      expect(now - v.arrivalAt.getTime()).toBeLessThanOrEqual(100 * 60_000);
    }
    expect(visits.some((v) => now - v.arrivalAt.getTime() >= 90 * 60_000)).toBe(true);
    for (const dept of ['M', 'O', 'N'] as const) {
      const tokens = visits.filter((v) => v.deptCode === dept).map((v) => v.token!);
      expect(tokens).toEqual([...tokens].sort());
    }
    expect(await Visit.countDocuments({ isSimulated: false })).toBe(0);
  });

  it('a second preload while one runs → 409', async () => {
    const e = makeEngine();
    const first = e.preloadMorning(cfg(), 3);
    expect(() => e.preloadMorning(cfg(), 3)).toThrow(/already running/);
    await first;
  });
});

describe('Bot doctors, technician and check-in (§19.2, §8A.10)', { timeout: 30_000 }, () => {
  it('full cycle: call → start → order tests → technician uploads (MRI+PET fused) → check-in → review → complete', async () => {
    const e = makeEngine({ orderTests: 1, notHere: 0 });
    const c = cfg({ deptMix: { M: 0, O: 0, N: 100 }, redFlagPct: 0, arrivalIntervalSec: 600 });
    await e.preloadMorning(c, 2);
    await e.start(c);
    await run(e, 8 * 60, 2);

    const visits = await Visit.find().lean();
    const reviewed = visits.filter((v) => v.lane === 'REVIEW' && v.status === 'COMPLETED');
    expect(reviewed.length).toBeGreaterThanOrEqual(1);
    const v = reviewed[0]!;
    expect(v.consult.notes).toMatch(/\(simulated\)$/);
    expect(v.consult.advice).toBeTruthy();
    expect(v.review.notes).toMatch(/\(simulated\)/);
    expect(v.reviewToken).toMatch(/^NR-\d{3}$/);
    expect(v.fusionStatus).toBe('READY');
    expect(fusion.calls.length).toBeGreaterThanOrEqual(1);

    const orders = await TestOrder.find({ visitId: v._id }).lean();
    expect(orders.map((o) => o.testKey).sort()).toEqual(['MRI', 'PET']);
    expect(
      orders.every((o) => o.status === 'COMPLETED' && o.isSimulated && o.files.length === 1),
    ).toBe(true);
    expect(orders.map((o) => o.files[0]!.originalName).sort()).toEqual(
      expect.arrayContaining([expect.stringMatching(/^simulated-mri-p\d\.png$/)]),
    );

    // Every record of the run is simulated; the audit trail is complete.
    expect(await Visit.countDocuments({ isSimulated: false })).toBe(0);
    expect(await TestOrder.countDocuments({ isSimulated: false })).toBe(0);
    expect(await AuditLog.countDocuments({ isSimulated: false })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'CHECK_IN', isSimulated: true })).toBe(
      visits.filter((x) => x.lane === 'REVIEW').length,
    );
    const actions = await AuditLog.distinct('action');
    expect(actions).toEqual(expect.arrayContaining(['CALL_NEXT', 'CHECK_IN']));
    expect(e.errors).toEqual([]);
  });

  it('"not here": the bot marks the patient MISSED (no-show later via housekeeping)', async () => {
    const e = makeEngine({ orderTests: 0, notHere: 1 });
    const c = cfg({ deptMix: { M: 100, O: 0, N: 0 }, redFlagPct: 0, arrivalIntervalSec: 600 });
    await e.preloadMorning(c, 2);
    await e.start(c);
    await run(e, 20);
    expect(await Visit.countDocuments({ status: 'MISSED', isSimulated: true })).toBe(2);
    expect(e.activity.notHere).toBe(2);
  });

  it('a human-driven doctor is never touched; a human call on a simulated patient is audited as simulated', async () => {
    human.add(h.m1.doctorId.toString());
    const e = makeEngine({ orderTests: 0, notHere: 0 });
    const c = cfg({ deptMix: { M: 100, O: 0, N: 0 }, redFlagPct: 0, arrivalIntervalSec: 600 });
    await e.preloadMorning(c, 6);
    await e.start(c);
    await run(e, 4 * 60, 2);
    expect(await Visit.countDocuments({ doctorId: h.m1.doctorId })).toBe(0);
    expect(
      await Visit.countDocuments({ doctorId: h.m2.doctorId, status: 'COMPLETED' }),
    ).toBeGreaterThan(0);

    const r = await callNext(ctx(h.m1, clock));
    expect(r.called?.isSimulated).toBe(true);
    const entry = await AuditLog.findOne({ action: 'CALL_NEXT', actorUserId: h.m1.userId }).lean();
    expect(entry?.isSimulated).toBe(true);
    // While m1's view is open the bot doesn't start m1's patient …
    await run(e, 30);
    expect((await Visit.findById(r.called!._id).lean())?.status).toBe('CALLED');
    // … once it is gone (after the grace period) the bot takes over and carries on.
    human.clear();
    await run(e, 2 * 60, 2);
    expect((await Visit.findById(r.called!._id).lean())?.status).toBe('COMPLETED');
  });

  it('bots never call a real patient; the real one waits for a human doctor', async () => {
    const real = await register(h, 'M', 'URGENT', at('09:00'));
    const e = makeEngine({ orderTests: 0, notHere: 0 });
    const c = cfg({ deptMix: { M: 100, O: 0, N: 0 }, redFlagPct: 0, arrivalIntervalSec: 600 });
    await e.preloadMorning(c, 3);
    await e.start(c);
    await run(e, 3 * 60, 2);
    expect((await Visit.findById(real._id).lean())?.status).toBe('WAITING');
    expect(await Visit.countDocuments({ isSimulated: true, status: 'COMPLETED' })).toBe(3);
  });

  it('returning simulated patients have the bot notes in their case history (§8A.10)', async () => {
    const e = makeEngine({ orderTests: 0, notHere: 0 });
    const c = cfg({ deptMix: { M: 100, O: 0, N: 0 }, redFlagPct: 0, arrivalIntervalSec: 10 });
    await e.start(c);
    await run(e, 20 * 60, 5);
    const back = await Visit.findOne({ tags: 'FOLLOW_UP', isSimulated: true }).lean();
    expect(back).not.toBeNull();
    const history = await getCaseHistory(back!._id.toString(), clock);
    expect(history.firstVisit).toBe(false);
    // Notes and advice were written, so nothing is "not recorded" for the earlier visit.
    expect(history.facts?.timeline[0]?.chiefComplaint).toBeTruthy();
    expect(history.facts?.notRecorded).toEqual([]);
  });

  it('toggles: auto-doctors off → nobody is called; auto-technician off → orders stay ORDERED', async () => {
    const e = makeEngine({ orderTests: 1, notHere: 0 });
    const c = cfg({
      deptMix: { M: 100, O: 0, N: 0 },
      redFlagPct: 0,
      arrivalIntervalSec: 600,
      autoDoctors: false,
    });
    await e.preloadMorning(c, 2);
    await e.start(c);
    await run(e, 60, 2);
    expect(await Visit.countDocuments({ status: { $ne: 'WAITING' } })).toBe(0);

    e.stop();
    await e.start({ ...c, autoDoctors: true, autoTechnician: false });
    await run(e, 5 * 60, 2);
    expect(await TestOrder.countDocuments({ status: 'ORDERED' })).toBeGreaterThan(0);
    expect(await TestOrder.countDocuments({ status: 'COMPLETED' })).toBe(0);
  });

  it('stopped engine does nothing on tick', async () => {
    const e = makeEngine();
    await e.start(cfg({ arrivalIntervalSec: 5 }));
    e.stop();
    await run(e, 60);
    expect(await Visit.countDocuments()).toBe(0);
  });
});
