// §17.10 GET /stats/today end to end: real registrations, calls and consults via the API.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  at,
  get,
  post,
  registerViaApi,
  setupApiHospital,
  useApiClock,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';
import { TestOrder } from '../models/TestOrder.js';
import { markReportsReady } from '../services/visits/reviews.js';

useMemoryMongo();
const clock = useApiClock();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

describe('GET /stats/today (§20.2)', () => {
  it('empty day: zeros, nulls and byDept for all three depts', async () => {
    const r = await get('/stats/today', h.tokens.staff);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      dept: null,
      maxWaitMinutes: 90,
      counts: { registered: 0, seen: 0, waiting: 0 },
      waits: { URGENT: { called: 0, avgMinutes: null } },
      triage: { fallbackPct: null },
    });
    expect(Object.keys(r.body.byDept)).toEqual(['M', 'O', 'N']);
  });

  it('a morning: registrations, waits per band at the call, a band change, consult time, per dept', async () => {
    clock.set(at('09:00'));
    const fever = await registerViaApi(h.tokens.staff, { name: 'A One', phone: '9811100001' }); // PRIORITY
    const mild = await registerViaApi(h.tokens.staff, {
      name: 'B Two',
      phone: '9811100002',
      chips: ['COUGH'],
      severity: 'Mild',
    }); // ROUTINE
    clock.set(at('09:10'));
    await registerViaApi(h.tokens.staff, { name: 'C Three', phone: '9811100003', dept: 'N' });
    expect([fever.status, mild.status]).toEqual([201, 201]);

    clock.set(at('09:20'));
    const first = await post('/queues/next', h.tokens.m1); // fever (PRIORITY) first
    expect(first.body.visit.band).toBe('PRIORITY');
    await post(`/visits/${first.body.visit._id}/start`, h.tokens.m1);
    clock.set(at('09:26'));
    await post(`/visits/${first.body.visit._id}/complete`, h.tokens.m1, {});
    clock.set(at('09:40'));
    const second = await post('/queues/next', h.tokens.m2);
    await post(`/visits/${second.body.visit._id}/band`, h.tokens.m2, {
      band: 'PRIORITY',
      reason: 'Looks unwell',
    });

    clock.set(at('10:00'));
    const all = (await get('/stats/today', h.tokens.staff)).body;
    expect(all.counts).toMatchObject({ registered: 3, seen: 1, waiting: 1 });
    expect(all.waits.PRIORITY).toEqual({ called: 1, avgMinutes: 20, maxMinutes: 20 });
    expect(all.waits.ROUTINE).toEqual({ called: 1, avgMinutes: 40, maxMinutes: 40 }); // band at the call
    expect(all.bandChanges).toEqual({ staff: 0, doctors: 1 });
    expect(all.consult.NEW).toEqual({ count: 1, avgMinutes: 6 });
    expect(all.triage.llm).toEqual({ ok: 0, failed: 0, skipped: 3 });
    expect(all.byDept.N.counts).toMatchObject({ registered: 1, waiting: 1, seen: 0 });

    const m = (await get('/stats/today?dept=M', h.tokens.staff)).body;
    expect(m.dept).toBe('M');
    expect(m.counts.registered).toBe(2);
    expect(m.byDept).toBeUndefined();
  });

  it('a New consult that ended in Order tests still counts after the review check-in', async () => {
    clock.set(at('09:00'));
    const reg = await registerViaApi(h.tokens.staff);
    const id = reg.body.visit._id;
    clock.set(at('09:05'));
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    clock.set(at('09:12'));
    const ordered = await post(`/visits/${id}/order-tests`, h.tokens.m1, {
      tests: [{ testKey: 'SUGAR' }],
    });
    expect(ordered.status).toBe(200);
    await TestOrder.updateMany({ visitId: id }, { $set: { status: 'COMPLETED' } });
    await markReportsReady(id);
    clock.set(at('11:00'));
    expect((await post(`/visits/${id}/check-in`, h.tokens.staff)).status).toBe(200);

    let s = (await get('/stats/today', h.tokens.staff)).body;
    expect(s.consult.NEW).toEqual({ count: 1, avgMinutes: 7 });
    expect(s.consult.REVIEW).toEqual({ count: 0, avgMinutes: null });

    clock.set(at('11:05'));
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    clock.set(at('11:08'));
    await post(`/visits/${id}/complete`, h.tokens.m1, {});
    s = (await get('/stats/today?dept=M', h.tokens.staff)).body;
    expect(s.consult.NEW).toEqual({ count: 1, avgMinutes: 7 });
    expect(s.consult.REVIEW).toEqual({ count: 1, avgMinutes: 3 });
  });

  it('a patient still waiting past maxWaitMinutes counts as capped', async () => {
    clock.set(at('08:00'));
    await registerViaApi(h.tokens.staff);
    clock.set(at('09:31'));
    expect((await get('/stats/today', h.tokens.staff)).body.capped).toBe(1);
  });

  it('technician → 403; no token → 401; bad dept → 400', async () => {
    expect((await get('/stats/today', h.tokens.tech)).status).toBe(403);
    expect((await get('/stats/today')).status).toBe(401);
    expect((await get('/stats/today?dept=X', h.tokens.staff)).status).toBe(400);
  });
});
