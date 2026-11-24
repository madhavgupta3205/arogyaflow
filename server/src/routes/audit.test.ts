// §17.10 GET /audit: filters, pagination and the readable fields (Prompt 13).
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../models/AuditLog.js';
import { TestOrder } from '../models/TestOrder.js';
import { markReportsReady } from '../services/visits/reviews.js';
import { Visit } from '../models/Visit.js';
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

useMemoryMongo();
const clock = useApiClock();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
  // M: a band change by staff and a call; N: a call by n1.
  clock.set(at('09:00'));
  const m = await registerViaApi(h.tokens.staff, { name: 'A One', phone: '9811100001' });
  await post(`/visits/${m.body.visit._id}/band`, h.tokens.staff, {
    band: 'URGENT',
    reason: 'Very pale',
  });
  clock.set(at('09:30'));
  await registerViaApi(h.tokens.staff, { name: 'B Two', phone: '9811100002', dept: 'N' });
  clock.set(at('10:00'));
  await post('/queues/next', h.tokens.m1);
  clock.set(at('10:30'));
  await post('/queues/next', h.tokens.n1);
});

describe('GET /audit (§20.1, §11.2g)', () => {
  it('newest first with who, token, dept and reason', async () => {
    const r = await get('/audit', h.tokens.staff);
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(3);
    expect(r.body.items.map((i: { action: string }) => i.action)).toEqual([
      'CALL_NEXT',
      'CALL_NEXT',
      'BAND_CHANGED',
    ]);
    const [nCall, mCall, band] = r.body.items;
    expect(nCall).toMatchObject({
      actorName: 'Dr. N1',
      actorRole: 'DOCTOR',
      token: 'N-001',
      deptCode: 'N',
      isSimulated: false,
    });
    expect(mCall).toMatchObject({ actorName: 'Dr. M1', token: 'M-001', deptCode: 'M' });
    expect(mCall.details).toMatchObject({ lane: 'NEW', band: 'URGENT', waitMinutes: 60 });
    expect(band).toMatchObject({
      actorName: 'Staff',
      reason: 'Very pale',
      details: { from: 'PRIORITY', to: 'URGENT' },
    });
  });

  it('filters: action, dept, from/to (inclusive)', async () => {
    const byAction = await get('/audit?action=BAND_CHANGED', h.tokens.staff);
    expect(byAction.body.items.map((i: { action: string }) => i.action)).toEqual(['BAND_CHANGED']);
    const byDept = await get('/audit?dept=N', h.tokens.staff);
    expect(byDept.body.items.map((i: { token: string }) => i.token)).toEqual(['N-001']);
    const from = at('09:30').toISOString();
    const to = at('10:00').toISOString();
    const range = await get(`/audit?from=${from}&to=${to}`, h.tokens.staff);
    expect(range.body.items.map((i: { token: string }) => i.token)).toEqual(['M-001']);
  });

  it('pagination: page and limit, total stays the full count', async () => {
    const p1 = await get('/audit?limit=2&page=1', h.tokens.staff);
    const p2 = await get('/audit?limit=2&page=2', h.tokens.staff);
    expect(p1.body).toMatchObject({ page: 1, limit: 2, total: 3 });
    expect(p1.body.items).toHaveLength(2);
    expect(p2.body.items).toHaveLength(1);
    expect(p2.body.items[0].action).toBe('BAND_CHANGED');
    expect((await get('/audit?limit=500', h.tokens.staff)).status).toBe(400);
  });

  it('a review action shows the review token; simulated entries are flagged', async () => {
    const v = await Visit.findOne({ token: 'M-001' });
    await Visit.updateOne({ _id: v!._id }, { $set: { reviewToken: 'MR-004', isSimulated: true } });
    await AuditLog.create({
      actorUserId: h.staffUserId,
      actorRole: 'STAFF',
      action: 'CHECK_IN',
      visitId: v!._id,
      at: at('11:00'),
      details: { reviewToken: 'MR-004' },
      isSimulated: true,
    });
    const r = await get('/audit?action=CHECK_IN', h.tokens.staff);
    expect(r.body.items[0]).toMatchObject({ token: 'MR-004', isSimulated: true });
  });

  it('each entry keeps the token the visit held then: NEW actions M-001, review-lane actions MR-001', async () => {
    const v = (await Visit.findOne({ token: 'M-001' }).lean())!;
    const id = v._id.toString();
    clock.set(at('10:05'));
    await post(`/visits/${id}/start`, h.tokens.m1);
    await post(`/visits/${id}/order-tests`, h.tokens.m1, { tests: [{ testKey: 'SUGAR' }] });
    await TestOrder.updateMany({ visitId: id }, { $set: { status: 'COMPLETED' } });
    await markReportsReady(id);
    clock.set(at('11:00'));
    expect((await post(`/visits/${id}/check-in`, h.tokens.staff)).status).toBe(200);
    clock.set(at('11:05'));
    expect((await post('/queues/next', h.tokens.m1)).body.visit.lane).toBe('REVIEW');
    await post(`/visits/${id}/band`, h.tokens.m1, { band: 'PRIORITY', reason: 'Better now' });
    clock.set(at('11:09'));
    expect((await post(`/visits/${id}/not-here`, h.tokens.m1)).status).toBe(200);

    const items = (await get('/audit?dept=M', h.tokens.staff)).body.items as {
      action: string;
      token: string;
      details: { lane?: string; token?: string };
    }[];
    const rows = items.map((i) => [i.action, i.token, i.details.lane]);
    expect(rows).toEqual([
      ['NOT_HERE', 'MR-001', 'REVIEW'],
      ['BAND_CHANGED', 'MR-001', 'REVIEW'],
      ['CALL_NEXT', 'MR-001', 'REVIEW'],
      ['CHECK_IN', 'MR-001', 'REVIEW'],
      ['CALL_NEXT', 'M-001', 'NEW'],
      ['BAND_CHANGED', 'M-001', 'NEW'],
    ]);
    expect(items.every((i) => i.details.token === i.token)).toBe(true);
  });

  it('a doctor reads only their own dept (ownDept)', async () => {
    const own = await get('/audit', h.tokens.n1);
    expect(own.body.items.every((i: { deptCode: string }) => i.deptCode === 'N')).toBe(true);
    expect((await get('/audit?dept=M', h.tokens.n1)).status).toBe(403);
  });
});
