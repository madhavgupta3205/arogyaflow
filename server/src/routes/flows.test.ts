import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../models/AuditLog.js';
import { Roster } from '../models/Roster.js';
import { TestOrder } from '../models/TestOrder.js';
import { Visit } from '../models/Visit.js';
import { runHousekeeping } from '../services/housekeeping/housekeeping.js';
import {
  PDF,
  pngDeclaring,
  PNG,
  app,
  at,
  auth,
  get,
  plusMin,
  post,
  registerViaApi,
  registrationBody,
  setupApiHospital,
  useApiClock,
  useRecordedEvents,
  useTempUploads,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';

useMemoryMongo();
const clock = useApiClock();
const events = useRecordedEvents();
useTempUploads();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

const upload = (orderId: string, file: Buffer, name: string, token = h.tokens.tech) =>
  request(app)
    .post(`/api/tests/${orderId}/complete`)
    .set(auth(token))
    .field('resultNote', 'ok')
    .attach('files', file, name);

describe('flow 1: register → queue → call next → complete', () => {
  it('runs end to end with the §15 events', async () => {
    const reg = await registerViaApi(h.tokens.staff);
    expect(reg.status).toBe(201);
    const { visit, slip } = reg.body;
    expect(visit.token).toBe('M-001'); // §12.1
    expect(visit.publicId).toMatch(/^[A-Za-z0-9_-]{10}$/); // §12.2
    expect(slip).toMatchObject({
      token: 'M-001',
      deptName: 'General Medicine',
      lane: 'NEW',
      patientPath: `/p/${visit.publicId}`,
      maxWaitMinutes: 90,
      estimate: { kind: 'NEXT' },
    });
    expect(JSON.stringify(slip)).not.toMatch(/PRIORITY|ROUTINE|URGENT|FEVER/); // §12.3

    const q = await get('/queues/M', h.tokens.staff);
    expect(q.status).toBe(200);
    expect(q.body.newLane).toHaveLength(1);
    expect(q.body.newLane[0]).toMatchObject({
      token: 'M-001',
      ahead: 0,
      patient: { name: 'Ramesh Kumar' },
    });
    expect(q.body.counters).toMatchObject({
      newWaiting: 1,
      reviewWaiting: 0,
      activeDoctors: 2,
      paused: false,
    });

    clock.set(at('10:05'));
    const next = await post('/queues/next', h.tokens.m1);
    expect(next.status).toBe(200);
    expect(next.body.visit).toMatchObject({ status: 'CALLED', roomCode: '101' });
    expect(events.map((e) => e.event)).toContain('visit:called');

    const id = visit._id;
    expect((await post(`/visits/${id}/start`, h.tokens.m1)).body.visit.status).toBe('IN_CONSULT');
    clock.set(at('10:12'));
    const done = await post(`/visits/${id}/complete`, h.tokens.m1, {
      chiefComplaint: 'Fever',
      advice: 'Paracetamol',
    });
    expect(done.status).toBe(200);
    expect(done.body.visit).toMatchObject({
      status: 'COMPLETED',
      outcome: 'TREATED',
      consult: { chiefComplaint: 'Fever', advice: 'Paracetamol' },
    });
    expect((await Roster.findOne({ doctorId: h.m1.doctorId }).lean())!.status).toBe('AVAILABLE');
    expect((await get('/queues/M', h.tokens.staff)).body.newLane).toHaveLength(0);
  });

  it('call next with nobody waiting → { empty: true } (E6)', async () => {
    const r = await post('/queues/next', h.tokens.m1);
    expect(r.body).toEqual({ empty: true, message: 'No patients waiting' });
  });
});

describe('flow 2: order tests → upload → reports ready → check-in → review', () => {
  it('runs the §6.4 loop over HTTP', async () => {
    const reg = await registerViaApi(h.tokens.staff, { phone: '9811100002' });
    const id = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    const ordered = await post(`/visits/${id}/order-tests`, h.tokens.m1, {
      tests: [{ testKey: 'SUGAR' }, { testKey: 'XRAY', note: 'chest PA' }],
      notes: 'Suspect infection',
    });
    expect(ordered.status).toBe(200);
    expect(ordered.body.visit).toMatchObject({
      status: 'TESTS_PENDING',
      consult: { notes: 'Suspect infection' },
    });
    expect(ordered.body.orders.map((o: { locationCode: string }) => o.locationCode)).toEqual([
      'L-1',
      'R-1',
    ]);

    const wl = await get('/tests/worklist', h.tokens.tech);
    expect(wl.body.items.map((i: { testKey: string }) => i.testKey).sort()).toEqual([
      'SUGAR',
      'XRAY',
    ]);
    const sugar = wl.body.items.find((i: { testKey: string }) => i.testKey === 'SUGAR');
    const xray = wl.body.items.find((i: { testKey: string }) => i.testKey === 'XRAY');
    expect(sugar).toMatchObject({
      token: 'M-001',
      orderedBy: 'Dr. M1',
      patient: { name: 'Ramesh Kumar' },
    });

    // LAB accepts a PDF; the visit waits for the X-ray.
    const s1 = await upload(sugar.orderId, PDF, 'sugar.pdf');
    expect(s1.status).toBe(200);
    expect(s1.body.order).toMatchObject({ status: 'COMPLETED', resultNote: 'ok' });
    expect((await Visit.findById(id).lean())!.status).toBe('TESTS_PENDING');

    // E23: radiology results must be images.
    const bad = await upload(xray.orderId, PDF, 'xray.pdf');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');

    events.length = 0;
    const s2 = await upload(xray.orderId, PNG, 'xray.png');
    expect(s2.status).toBe(200);
    expect((await Visit.findById(id).lean())!.status).toBe('REPORTS_READY'); // T11
    expect(events.filter((e) => e.event === 'tests:changed').length).toBeGreaterThan(0);

    // Authenticated file route (§17.7).
    const f = s2.body.order.files[0];
    const file = await get(`/files/${id}/${xray.orderId}/${f.path}`, h.tokens.m1);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect((await get(`/files/${id}/${xray.orderId}/${f.path}`, h.tokens.staff)).status).toBe(403);
    expect((await get(`/files/${id}/${xray.orderId}/..%2F..%2Fx`, h.tokens.m1)).status).toBe(404);

    // Next day: staff find the visit by phone and check it in.
    clock.set(at('10:00', '2026-11-17'));
    await Roster.create({ date: '2026-11-17', doctorId: h.m1.doctorId, roomCode: '101' });
    const found = await get('/visits/search?q=9811100002', h.tokens.staff);
    expect(found.body.results.map((r: { visit: { _id: string } }) => r.visit._id)).toContain(id);
    const ci = await post(`/visits/${id}/check-in`, h.tokens.staff);
    expect(ci.status).toBe(200);
    expect(ci.body.visit).toMatchObject({
      status: 'WAITING',
      lane: 'REVIEW',
      reviewToken: 'MR-001',
    });
    expect(ci.body.visit.reviewReservedUntil).toBeTruthy(); // preferred doctor rostered

    const q = await get('/queues/M', h.tokens.m1);
    expect(q.body.reviewLane[0]).toMatchObject({
      token: 'MR-001',
      preferredDoctorId: h.m1.doctorId.toString(),
    });

    const call = await post('/queues/next', h.tokens.m1);
    expect(call.body).toMatchObject({ lane: 'REVIEW', visit: { status: 'CALLED' } });
    await post(`/visits/${id}/start`, h.tokens.m1);
    const done = await post(`/visits/${id}/complete`, h.tokens.m1, { notes: 'Reports normal' });
    expect(done.body.visit).toMatchObject({
      status: 'COMPLETED',
      outcome: 'TREATED',
      review: { notes: 'Review — 17 Nov, 10:00\nReports normal' }, // dated entry (appends on a 2nd review)
    });
  });

  it('upload checks: no files, > 5 files, > 10 MB, wrong field', async () => {
    const reg = await registerViaApi(h.tokens.staff);
    const id = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    const { orders } = (
      await post(`/visits/${id}/order-tests`, h.tokens.m1, { tests: [{ testKey: 'CBC' }] })
    ).body;
    const oid = orders[0]._id;
    const none = await request(app)
      .post(`/api/tests/${oid}/complete`)
      .set(auth(h.tokens.tech))
      .field('resultNote', 'x');
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe('NO_FILES');

    let six = request(app).post(`/api/tests/${oid}/complete`).set(auth(h.tokens.tech));
    for (let i = 0; i < 6; i++) six = six.attach('files', PDF, `r${i}.pdf`);
    expect((await six).status).toBe(400);

    const big = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]);
    const tooBig = await upload(oid, big, 'big.pdf');
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.error.code).toBe('FILE_TOO_LARGE');

    // A 46-byte PNG declaring 20000×20000 pixels (decompression bomb) is refused too.
    const bomb = await upload(oid, pngDeclaring(20000, 20000), 'bomb.png');
    expect(bomb.status).toBe(400);
    expect(bomb.body.error).toMatchObject({
      code: 'IMAGE_TOO_LARGE',
      message: 'bomb.png is 20000×20000 pixels; images must be at most 4096×4096',
    });

    expect((await upload(oid, PDF, 'r.pdf', h.tokens.m1)).status).toBe(403); // technicians only
    expect((await Visit.findById(id).lean())!.status).toBe('TESTS_PENDING');
  });

  it('cancelling every order still moves the visit to REPORTS_READY (§9.5, E17), audited', async () => {
    const reg = await registerViaApi(h.tokens.staff);
    const id = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    const { orders } = (
      await post(`/visits/${id}/order-tests`, h.tokens.m1, { tests: [{ testKey: 'CBC' }] })
    ).body;
    expect((await post(`/tests/${orders[0]._id}/cancel`, h.tokens.tech, {})).status).toBe(400);
    const c = await post(`/tests/${orders[0]._id}/cancel`, h.tokens.tech, {
      reason: 'Patient left',
    });
    expect(c.body.order).toMatchObject({ status: 'CANCELLED', cancelReason: 'Patient left' });
    expect((await Visit.findById(id).lean())!.status).toBe('REPORTS_READY');
    expect(await AuditLog.findOne({ action: 'TEST_CANCELLED' }).lean()).toMatchObject({
      reason: 'Patient left',
    });
    expect(
      (await post(`/tests/${orders[0]._id}/cancel`, h.tokens.tech, { reason: 'again' })).status,
    ).toBe(409);
  });
});

describe('closed visits take no results (T13, E17)', () => {
  async function visitWithOrder(phone: string) {
    const reg = await registerViaApi(h.tokens.staff, { phone });
    const id: string = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    const { orders } = (
      await post(`/visits/${id}/order-tests`, h.tokens.m1, { tests: [{ testKey: 'CBC' }] })
    ).body;
    return { id, orderId: orders[0]._id as string };
  }

  it('housekeeping T13 cancels the still-ORDERED tests and emits tests:changed; upload → 409', async () => {
    const { id, orderId } = await visitWithOrder('9811100005');
    const validUntil = (await Visit.findById(id).lean())!.reviewValidUntil!;
    events.length = 0;
    await runHousekeeping(plusMin(validUntil, 1));
    expect(await Visit.findById(id).lean()).toMatchObject({
      status: 'COMPLETED',
      outcome: 'EXPIRED',
    });
    expect(await TestOrder.findById(orderId).lean()).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'Review expired',
    });
    expect(events.some((e) => e.event === 'tests:changed' && e.payload.visitId === id)).toBe(true);
    expect((await get('/tests/worklist', h.tokens.tech)).body.items).toEqual([]);
    const late = await upload(orderId, PDF, 'cbc.pdf');
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('ORDER_NOT_OPEN');
  });

  it('an order left ORDERED on a visit that is not TESTS_PENDING → 409 VISIT_NOT_OPEN', async () => {
    const { id, orderId } = await visitWithOrder('9811100006');
    await Visit.updateOne({ _id: id }, { $set: { status: 'COMPLETED', outcome: 'EXPIRED' } });
    const up = await upload(orderId, PDF, 'cbc.pdf');
    expect(up.status).toBe(409);
    expect(up.body.error.code).toBe('VISIT_NOT_OPEN');
    const c = await post(`/tests/${orderId}/cancel`, h.tokens.tech, { reason: 'Patient left' });
    expect(c.body.error.code).toBe('VISIT_NOT_OPEN');
    expect((await TestOrder.findById(orderId).lean())!.status).toBe('ORDERED');
  });
});

describe('E1 / E2 duplicate registration', () => {
  it('409 with the existing token for the same patient, dept and day; another dept is allowed', async () => {
    const first = await registerViaApi(h.tokens.staff);
    const dup = await registerViaApi(h.tokens.staff, { name: '  ramesh KUMAR ' });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({
      code: 'DUPLICATE_VISIT',
      details: { token: 'M-001', publicId: first.body.visit.publicId },
    });
    expect(await Visit.countDocuments()).toBe(1);
    const other = await registerViaApi(h.tokens.staff, { dept: 'N' });
    expect(other.status).toBe(201);
    expect(other.body.visit.token).toBe('N-001');
    // Same phone, different name = a different patient (family member).
    expect((await registerViaApi(h.tokens.staff, { name: 'Sunita Kumar' })).status).toBe(201);
  });
});

describe('E14 re-registration', () => {
  it('blocked while MISSED; allowed after the second miss (NO_SHOW), with a new token', async () => {
    const reg = await registerViaApi(h.tokens.staff);
    const id = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    expect((await post(`/visits/${id}/not-here`, h.tokens.m1)).body.visit.status).toBe('MISSED');
    expect((await registerViaApi(h.tokens.staff)).status).toBe(409);

    const rj = await post(`/visits/${id}/rejoin`, h.tokens.staff);
    expect(rj.body.visit).toMatchObject({ status: 'WAITING', token: 'M-001' }); // §12.1 keeps token
    await post('/queues/next', h.tokens.m1);
    const second = await post(`/visits/${id}/not-here`, h.tokens.m1);
    expect(second.body.visit).toMatchObject({ status: 'COMPLETED', outcome: 'NO_SHOW' }); // E13

    const again = await registerViaApi(h.tokens.staff);
    expect(again.status).toBe(201);
    expect(again.body.visit.token).toBe('M-002');
  });

  it('after the rejoin window: rejoin refused, housekeeping T7 → NO_SHOW, then re-register', async () => {
    const reg = await registerViaApi(h.tokens.staff);
    const id = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/not-here`, h.tokens.m1);
    clock.set(plusMin(at('10:00'), 31));
    const late = await post(`/visits/${id}/rejoin`, h.tokens.staff);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('REJOIN_WINDOW_EXPIRED');
    await runHousekeeping(clock.get());
    expect((await Visit.findById(id).lean())!.outcome).toBe('NO_SHOW');
    expect((await registerViaApi(h.tokens.staff)).status).toBe(201);
  });

  it('re-register right after the window, before housekeeping runs T7', async () => {
    const reg = await registerViaApi(h.tokens.staff);
    const id = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/not-here`, h.tokens.m1); // missedAt 10:00
    clock.set(plusMin(at('10:00'), 30)); // still inside the 30-min window
    expect((await registerViaApi(h.tokens.staff)).status).toBe(409);
    clock.set(plusMin(at('10:00'), 31));
    const again = await registerViaApi(h.tokens.staff);
    expect(again.status).toBe(201);
    expect(again.body.visit.token).toBe('M-002');
    expect((await Visit.findById(id).lean())!.status).toBe('MISSED'); // T7 not run yet
  });
});

describe('E1 for a checked-in review (dated an earlier day)', () => {
  it('blocks a same-dept registration while the review is WAITING, CALLED or IN_CONSULT', async () => {
    const reg = await registerViaApi(h.tokens.staff, { phone: '9811100007' });
    const id = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    const { orders } = (
      await post(`/visits/${id}/order-tests`, h.tokens.m1, { tests: [{ testKey: 'CBC' }] })
    ).body;
    await upload(orders[0]._id, PDF, 'cbc.pdf');

    clock.set(at('10:00', '2026-11-17'));
    await Roster.create({ date: '2026-11-17', doctorId: h.m1.doctorId, roomCode: '101' });
    expect((await post(`/visits/${id}/check-in`, h.tokens.staff)).status).toBe(200);
    expect((await Visit.findById(id).lean())!.date).toBe('2026-11-16');

    const dupWaiting = await registerViaApi(h.tokens.staff, { phone: '9811100007' });
    expect(dupWaiting.status).toBe(409);
    expect(dupWaiting.body.error).toMatchObject({
      code: 'DUPLICATE_VISIT',
      details: { visitId: id, token: 'MR-001' },
    });
    await post('/queues/next', h.tokens.m1);
    expect((await registerViaApi(h.tokens.staff, { phone: '9811100007' })).status).toBe(409);
    await post(`/visits/${id}/start`, h.tokens.m1);
    expect((await registerViaApi(h.tokens.staff, { phone: '9811100007' })).status).toBe(409);
    // Another dept is still allowed (E2); once the review is done, so is this one.
    expect((await registerViaApi(h.tokens.staff, { phone: '9811100007', dept: 'N' })).status).toBe(
      201,
    );
    await post(`/visits/${id}/complete`, h.tokens.m1, { notes: 'Reports normal' });
    expect((await registerViaApi(h.tokens.staff, { phone: '9811100007' })).status).toBe(201);
  });

  it('blocks while the review is MISSED inside its rejoin window, then allows', async () => {
    const reg = await registerViaApi(h.tokens.staff, { phone: '9811100012' });
    const id = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    const { orders } = (
      await post(`/visits/${id}/order-tests`, h.tokens.m1, { tests: [{ testKey: 'CBC' }] })
    ).body;
    await upload(orders[0]._id, PDF, 'cbc.pdf');

    clock.set(at('10:00', '2026-11-17'));
    await Roster.create({ date: '2026-11-17', doctorId: h.m1.doctorId, roomCode: '101' });
    await post(`/visits/${id}/check-in`, h.tokens.staff);
    await post('/queues/next', h.tokens.m1);
    const miss = await post(`/visits/${id}/not-here`, h.tokens.m1); // missedAt 10:00
    expect(miss.body.visit).toMatchObject({ status: 'MISSED', lane: 'REVIEW', date: '2026-11-16' });

    clock.set(plusMin(at('10:00', '2026-11-17'), 30));
    const dup = await registerViaApi(h.tokens.staff, { phone: '9811100012' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details).toMatchObject({ visitId: id, token: 'MR-001' });
    clock.set(plusMin(at('10:00', '2026-11-17'), 31));
    expect((await registerViaApi(h.tokens.staff, { phone: '9811100012' })).status).toBe(201);
  });
});

describe('§8.9 / E12 reasons pass through POST /visits', () => {
  const chest = { chips: ['CHEST_PAIN'], freeText: 'seene mein dard aur pasina', age: 55 };

  it('red flag without an override reason → 400; with one → 201 + RED_FLAG_OVERRIDDEN', async () => {
    const no = await registerViaApi(h.tokens.staff, chest);
    expect(no.status).toBe(400);
    expect(no.body.error.code).toBe('RED_FLAG_OVERRIDE_REASON_REQUIRED');
    const yes = await registerViaApi(h.tokens.staff, {
      ...chest,
      redFlagOverrideReason: 'Pain is chronic, ECG normal last week',
    });
    expect(yes.status).toBe(201);
    expect(yes.body.visit.band).toBe('URGENT');
    expect(await AuditLog.findOne({ action: 'RED_FLAG_OVERRIDDEN' }).lean()).toMatchObject({
      reason: 'Pain is chronic, ECG normal last week',
    });
  });

  it('band change without changeReason → 400; with one → BAND_CHANGED with the reason', async () => {
    const no = await registerViaApi(h.tokens.staff, { finalBand: 'URGENT' });
    expect(no.status).toBe(400);
    expect(no.body.error.code).toBe('BAND_CHANGE_REASON_REQUIRED');
    const yes = await registerViaApi(h.tokens.staff, {
      finalBand: 'URGENT',
      changeReason: 'Looks very unwell',
    });
    expect(yes.status).toBe(201);
    expect(yes.body.visit.triage).toMatchObject({
      changedByStaff: true,
      changeReason: 'Looks very unwell',
    });
    expect(await AuditLog.findOne({ action: 'BAND_CHANGED' }).lean()).toMatchObject({
      reason: 'Looks very unwell',
    });
  });

  it('a tampered triageResult (lower band, dropped red flag, other inputs) → 400 TRIAGE_MISMATCH', async () => {
    const body = await registrationBody(h.tokens.staff, chest);
    const tampered = [
      { ...body.triageResult, suggestedBand: 'ROUTINE', redFlags: [] },
      { ...body.triageResult, redFlags: [] },
      { ...body.triageResult, chips: ['COUGH'] },
      { ...body.triageResult, symptoms: [] },
      { ...body.triageResult, confidence: 'HIGH' }, // rules say MEDIUM (free text, no LLM)
    ];
    for (const triageResult of tampered) {
      const r = await post('/visits', h.tokens.staff, {
        ...body,
        triageResult,
        redFlagOverrideReason: 'x',
      });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('TRIAGE_MISMATCH');
    }
    const ageMismatch = await post('/visits', h.tokens.staff, {
      ...body,
      patient: { ...body.patient, age: 30 },
      redFlagOverrideReason: 'x',
    });
    expect(ageMismatch.body.error.code).toBe('TRIAGE_MISMATCH');
    expect(await Visit.countDocuments()).toBe(0);
  });

  it('without the LLM, an extra symptom, red flag or higher suggestedBand → 400; staff raise via finalBand', async () => {
    const body = await registrationBody(h.tokens.staff, { phone: '9811100011' });
    const result = body.triageResult as unknown as {
      symptoms: string[];
      suggestedBand: string;
      llmStatus: string;
    };
    expect(result).toMatchObject({ llmStatus: 'SKIPPED', suggestedBand: 'PRIORITY' });
    const tampered = [
      { ...result, symptoms: [...result.symptoms, 'HEADACHE'] },
      { ...result, redFlags: ['RESPIRATORY'] },
      { ...result, suggestedBand: 'URGENT' },
    ];
    for (const triageResult of tampered) {
      const r = await post('/visits', h.tokens.staff, {
        ...body,
        triageResult,
        finalBand: 'URGENT',
      });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('TRIAGE_MISMATCH');
    }
    expect(await Visit.countDocuments()).toBe(0);
    const raised = await post('/visits', h.tokens.staff, {
      ...body,
      finalBand: 'URGENT',
      changeReason: 'Observed condition',
    });
    expect(raised.status).toBe(201);
    expect(raised.body.visit).toMatchObject({
      band: 'URGENT',
      triage: { suggestedBand: 'PRIORITY', changedByStaff: true },
    });
  });

  it('stores the signed reasons; edited reasons → 400 TRIAGE_MISMATCH', async () => {
    const body = await registrationBody(h.tokens.staff, { phone: '9811100008' });
    const genuine = (body.triageResult as unknown as { reasons: string[] }).reasons;
    const edited = await post('/visits', h.tokens.staff, {
      ...body,
      triageResult: { ...body.triageResult, reasons: ['Fast-track: VIP'] },
    });
    expect(edited.status).toBe(400);
    expect(edited.body.error.code).toBe('TRIAGE_MISMATCH');
    const r = await post('/visits', h.tokens.staff, body);
    expect(r.status).toBe(201);
    const stored = await Visit.findById(r.body.visit._id).lean();
    expect(stored!.triage!.reasons).toEqual(genuine);
  });

  it('NURSE_CHECK follows the verified confidence: a client claiming HIGH for LOW → 400', async () => {
    const body = await registrationBody(h.tokens.staff, { chips: ['OTHER'] });
    expect(body.triageResult).toMatchObject({ confidence: 'LOW' });
    const r = await post('/visits', h.tokens.staff, {
      ...body,
      triageResult: { ...body.triageResult, confidence: 'HIGH' },
    });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('TRIAGE_MISMATCH');
  });

  it('follow-up and LOW confidence add FOLLOW_UP and NURSE_CHECK tags', async () => {
    const r = await registerViaApi(h.tokens.staff, { chips: ['OTHER'], followUp: true });
    expect(r.status).toBe(201);
    expect(r.body.visit.tags).toEqual(['FOLLOW_UP', 'NURSE_CHECK']);
  });

  it('POST /visits/emergency → COMPLETED / EMERGENCY, no queue token', async () => {
    const body = await registrationBody(h.tokens.staff, chest);
    const r = await post('/visits/emergency', h.tokens.staff, {
      patient: body.patient,
      deptCode: 'M',
      triageInput: body.triageInput,
      triageResult: body.triageResult,
      previewToken: body.previewToken,
    });
    expect(r.status).toBe(201);
    expect(r.body.visit).toMatchObject({ status: 'COMPLETED', outcome: 'EMERGENCY' });
    expect(r.body.visit.token).toBeUndefined();
  });
});

describe('Order tests / Refer save the screen fields; reviews append (Prompt 6 review)', () => {
  const screen = { chiefComplaint: 'Fever 3 days', notes: 'Chest clear', advice: 'Fluids' };

  async function inConsult(phone: string) {
    const id = (await registerViaApi(h.tokens.staff, { phone })).body.visit._id as string;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    return id;
  }

  async function toReview(id: string) {
    const orders = (await TestOrder.find({ visitId: id, status: 'ORDERED' }).lean()) ?? [];
    for (const o of orders) await upload(o._id.toString(), PDF, 'r.pdf');
    await post(`/visits/${id}/check-in`, h.tokens.staff);
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
  }

  it('order-tests saves chiefComplaint, notes and advice to consult', async () => {
    const id = await inConsult('9811100031');
    const r = await post(`/visits/${id}/order-tests`, h.tokens.m1, {
      tests: [{ testKey: 'CBC' }],
      ...screen,
    });
    expect(r.status).toBe(200);
    expect((await Visit.findById(id).lean())!.consult).toMatchObject(screen);
  });

  it('refer saves chiefComplaint, notes and advice to consult (the referral note stays in the audit)', async () => {
    const id = await inConsult('9811100032');
    const r = await post(`/visits/${id}/refer`, h.tokens.m1, {
      targetDept: 'N',
      note: 'Needs neuro opinion',
      ...screen,
    });
    expect(r.status).toBe(200);
    expect((await Visit.findById(id).lean())!.consult).toMatchObject(screen);
  });

  it('a second review appends under a dated heading; Order more tests and Refer from a review save too', async () => {
    const id = await inConsult('9811100033');
    await post(`/visits/${id}/order-tests`, h.tokens.m1, { tests: [{ testKey: 'CBC' }] });
    await toReview(id); // 10:00 IST

    // First review → Order more tests (T15) with the review fields.
    await post(`/visits/${id}/order-tests`, h.tokens.m1, {
      tests: [{ testKey: 'LFT' }],
      notes: 'CBC normal',
      advice: 'Repeat LFT',
    });
    let v = (await Visit.findById(id).lean())!;
    expect(v.review).toMatchObject({
      notes: 'Review — 16 Nov, 10:00\nCBC normal',
      advice: 'Review — 16 Nov, 10:00\nRepeat LFT',
    });

    // Second review → Refer: earlier review kept, new entry appended.
    clock.set(at('11:30'));
    await toReview(id);
    const r = await post(`/visits/${id}/refer`, h.tokens.m1, {
      targetDept: 'O',
      note: 'Ortho opinion',
      notes: 'LFT normal',
    });
    expect(r.status).toBe(200);
    v = (await Visit.findById(id).lean())!;
    expect(v.review!.notes).toBe(
      'Review — 16 Nov, 10:00\nCBC normal\n\nReview — 16 Nov, 11:30\nLFT normal',
    );
    expect(v.review!.advice).toBe('Review — 16 Nov, 10:00\nRepeat LFT'); // not sent → unchanged
  });
});
