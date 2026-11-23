// §17.10 demo routes: STAFF only, zod-checked config, start/stop/preload/reset/status.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Patient } from '../models/Patient.js';
import { Visit } from '../models/Visit.js';
import { demoEngine } from '../services/demo/index.js';
import {
  at,
  get,
  post,
  registerViaApi,
  setupApiHospital,
  useApiClock,
  useTempUploads,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';

useMemoryMongo();
useTempUploads();
const clock = useApiClock();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});
afterEach(async () => {
  demoEngine.halt();
  await demoEngine.settle();
});

const quiet = { realTriage: false, arrivalIntervalSec: 600, autoDoctors: false };

async function waitForPreload() {
  for (let i = 0; i < 200; i++) {
    const s = (await get('/demo/status', h.tokens.staff)).body;
    if (s.preload && !s.preload.running) return s;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('preload did not finish');
}

describe('demo routes (§17.10, §19)', () => {
  it('STAFF only: doctor and technician 403, no token 401', async () => {
    for (const path of ['/demo/start', '/demo/stop', '/demo/preload', '/demo/reset']) {
      expect((await post(path, h.tokens.m1, {})).status).toBe(403);
      expect((await post(path, h.tokens.tech, {})).status).toBe(403);
      expect((await post(path, undefined, {})).status).toBe(401);
    }
    expect((await get('/demo/status', h.tokens.m1)).status).toBe(403);
  });

  it('status: stopped by default with the §19.2 defaults; the doctors and who drives them', async () => {
    const s = (await get('/demo/status', h.tokens.staff)).body;
    expect(s).toMatchObject({
      running: false,
      config: {
        arrivalIntervalSec: 20,
        bandMix: { URGENT: 15, PRIORITY: 35, ROUTINE: 50 },
        redFlagPct: 3,
        deptMix: { M: 50, O: 25, N: 25 },
        realTriage: true,
        autoDoctors: true,
        autoTechnician: true,
        autoCheckIn: true,
      },
      preloadCount: 40,
      simulated: { patients: 0, visits: 0 },
    });
    expect(s.doctors.map((d: { name: string; driver: string }) => [d.name, d.driver])).toEqual([
      ['Dr. M1', 'NO_BOTS'],
      ['Dr. M2', 'NO_BOTS'],
      ['Dr. N1', 'NO_BOTS'],
    ]);
  });

  it.each([
    [{ deptMix: { M: 50, O: 25, N: 20 } }, 'Department mix must add up to 100%'],
    [{ bandMix: { URGENT: 60, PRIORITY: 30, ROUTINE: 20 } }, 'Band mix must add up to 100%'],
    [{ deptMix: { M: -10, O: 60, N: 50 } }, ''],
    [{ arrivalIntervalSec: 1 }, ''],
    [{ redFlagPct: 101 }, ''],
  ])('bad config %j → 400', async (body, message) => {
    const r = await post('/demo/start', h.tokens.staff, body);
    expect(r.status).toBe(400);
    if (message) expect(JSON.stringify(r.body)).toContain(message);
  });

  it('a department may be 0% (kept free for live patients)', async () => {
    const r = await post('/demo/start', h.tokens.staff, {
      ...quiet,
      deptMix: { M: 0, O: 50, N: 50 },
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ running: true, config: { deptMix: { M: 0, O: 50, N: 50 } } });
    expect((await post('/demo/stop', h.tokens.staff)).body.running).toBe(false);
  });

  it('preload 202 → progress → 40 simulated patients; reset removes them and keeps the real one', async () => {
    clock.set(at('10:00'));
    const real = await registerViaApi(h.tokens.staff, {
      name: 'Real Patient',
      phone: '9811100009',
    });
    expect(real.status).toBe(201);
    const r = await post('/demo/preload', h.tokens.staff, quiet);
    expect(r.status).toBe(202);
    const s = await waitForPreload();
    expect(s.preload).toMatchObject({ done: 40, total: 40 });
    expect(s.simulated.patients).toBe(40);

    const reset = await post('/demo/reset', h.tokens.staff);
    expect(reset.status).toBe(200);
    expect(reset.body.deleted).toMatchObject({ visits: 40, patients: 40 });
    expect(reset.body.status.simulated).toMatchObject({ patients: 0, visits: 0 });
    expect(await Visit.countDocuments()).toBe(1);
    expect(await Patient.countDocuments({ name: 'Real Patient' })).toBe(1);
  });
});
