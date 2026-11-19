// §17 addition (Prompt 8, approved 2026-11-19): GET /tests/completed-today, the
// Diagnostics Desk "Recently completed (today)" list (§11.4).
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestOrder } from '../models/TestOrder.js';
import {
  PDF,
  PNG,
  app,
  at,
  auth,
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
const clock = useApiClock();
useTempUploads();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

async function orderTests(phone: string, name: string, tests: string[]) {
  const id = (await registerViaApi(h.tokens.staff, { phone, name })).body.visit._id as string;
  await post(`/visits/${id}/call`, h.tokens.m1, { reason: 'test order' });
  await post(`/visits/${id}/start`, h.tokens.m1);
  const res = await post(`/visits/${id}/order-tests`, h.tokens.m1, {
    tests: tests.map((testKey) => ({ testKey })),
  });
  expect(res.status).toBe(200);
  const orders = await TestOrder.find({ visitId: id }).lean();
  return Object.fromEntries(orders.map((o) => [o.testKey, o._id.toString()]));
}

const upload = (orderId: string, file: Buffer, name: string) =>
  request(app)
    .post(`/api/tests/${orderId}/complete`)
    .set(auth(h.tokens.tech))
    .field('resultNote', 'Normal')
    .attach('files', file, name);

type Row = { orderId: string; testKey: string; category: string; [k: string]: unknown };

describe('GET /tests/completed-today', () => {
  it('lists today’s completed orders newest first, with the category filter', async () => {
    const a = await orderTests('9811100001', 'Asha Rani', ['CBC', 'XRAY', 'SUGAR']);
    const b = await orderTests('9811100002', 'Bala Singh', ['KFT']);

    clock.set(at('10:30'));
    expect((await upload(a.CBC!, PDF, 'cbc.pdf')).status).toBe(200);
    clock.set(at('10:40'));
    expect((await upload(a.XRAY!, PNG, 'xray.png')).status).toBe(200);
    clock.set(at('10:50'));
    expect((await upload(b.KFT!, PDF, 'kft.pdf')).status).toBe(200);
    // Cancelled and still-ORDERED orders are not "completed".
    await post(`/tests/${a.SUGAR}/cancel`, h.tokens.tech, { reason: 'Patient did not come' });

    const res = await get('/tests/completed-today', h.tokens.tech);
    expect(res.status).toBe(200);
    const items = res.body.items as Row[];
    expect(items.map((i) => i.testKey)).toEqual(['KFT', 'XRAY', 'CBC']);
    expect(items[2]).toMatchObject({
      orderId: a.CBC,
      token: 'M-001',
      patient: { name: 'Asha Rani' },
      testName: 'Complete Blood Count',
      category: 'LAB',
      completedBy: 'Tech',
      fileCount: 1,
      resultNote: 'Normal',
    });
    expect(new Date(items[2]!.completedAt as string).toISOString()).toBe(at('10:30').toISOString());

    const lab = (await get('/tests/completed-today?category=LAB', h.tokens.tech)).body
      .items as Row[];
    expect(lab.map((i) => i.testKey)).toEqual(['KFT', 'CBC']);
    const rad = (await get('/tests/completed-today?category=RADIOLOGY', h.tokens.tech)).body
      .items as Row[];
    expect(rad.map((i) => i.testKey)).toEqual(['XRAY']);
  });

  it('leaves out orders completed before 00:00 IST today', async () => {
    const a = await orderTests('9811100001', 'Asha Rani', ['CBC', 'XRAY']);
    await upload(a.CBC!, PDF, 'cbc.pdf');
    await upload(a.XRAY!, PNG, 'xray.png');
    await TestOrder.updateOne({ _id: a.CBC }, { completedAt: new Date(at('00:00').getTime() - 1) });
    const items = (await get('/tests/completed-today', h.tokens.tech)).body.items as Row[];
    expect(items.map((i) => i.testKey)).toEqual(['XRAY']);
  });

  it('is for technicians only and validates the query', async () => {
    expect((await get('/tests/completed-today')).status).toBe(401);
    expect((await get('/tests/completed-today', h.tokens.staff)).status).toBe(403);
    expect((await get('/tests/completed-today', h.tokens.m1)).status).toBe(403);
    expect((await get('/tests/completed-today?category=BLOOD', h.tokens.tech)).status).toBe(400);
    expect((await get('/tests/completed-today', h.tokens.tech)).body.items).toEqual([]);
  });
});

// §16 addition (Prompt 8 review): each TestOrder keeps the visit's token from when it
// was ordered, so a review check-in (T12, new review token) doesn't relabel old orders.
describe('TestOrder.token', () => {
  it('keeps the original token after the review check-in; T15 orders get the review token', async () => {
    const a = await orderTests('9811100001', 'Asha Rani', ['CBC', 'XRAY']);
    const visitId = (await TestOrder.findById(a.CBC).lean())!.visitId.toString();
    expect((await TestOrder.findById(a.CBC).lean())!.token).toBe('M-001');
    expect((await upload(a.CBC!, PDF, 'cbc.pdf')).status).toBe(200);
    expect((await upload(a.XRAY!, PNG, 'xray.png')).status).toBe(200);

    const ci = await post(`/visits/${visitId}/check-in`, h.tokens.staff);
    expect(ci.status).toBe(200);
    expect(ci.body.visit).toMatchObject({ lane: 'REVIEW', reviewToken: 'MR-001' });

    const done = (await get('/tests/completed-today', h.tokens.tech)).body.items as Row[];
    expect(done.map((i) => `${i.testKey} ${String(i.token)}`).sort()).toEqual([
      'CBC M-001',
      'XRAY M-001',
    ]);

    // T15: the review orders a new test; it carries the review token.
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${visitId}/start`, h.tokens.m1);
    const t15 = await post(`/visits/${visitId}/order-tests`, h.tokens.m1, {
      tests: [{ testKey: 'KFT' }],
    });
    expect(t15.status).toBe(200);
    const work = (await get('/tests/worklist', h.tokens.tech)).body.items as Row[];
    expect(work.map((i) => [i.testKey, i.token])).toEqual([['KFT', 'MR-001']]);
    const after = (await get('/tests/completed-today', h.tokens.tech)).body.items as Row[];
    expect(after.map((i) => i.token)).toEqual(['M-001', 'M-001']);
  });
});

describe('POST /tests/:id/complete and /cancel (§4.2: TECHNICIAN only)', () => {
  it('returns 403 for DOCTOR and STAFF and leaves the order open', async () => {
    const a = await orderTests('9811100001', 'Asha Rani', ['CBC']);
    for (const token of [h.tokens.m1, h.tokens.staff]) {
      const complete = await request(app)
        .post(`/api/tests/${a.CBC}/complete`)
        .set(auth(token))
        .attach('files', PDF, 'cbc.pdf');
      expect(complete.status).toBe(403);
      const cancel = await post(`/tests/${a.CBC}/cancel`, token, { reason: 'Not needed' });
      expect(cancel.status).toBe(403);
    }
    expect((await TestOrder.findById(a.CBC).lean())!.status).toBe('ORDERED');
  });
});
