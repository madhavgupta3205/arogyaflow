import { beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../models/AuditLog.js';
import { Roster } from '../models/Roster.js';
import { getSettings, Settings } from '../models/Settings.js';
import { TestOrder } from '../models/TestOrder.js';
import { Visit } from '../models/Visit.js';
import {
  DATE,
  at,
  get,
  post,
  registerViaApi,
  setupApiHospital,
  useApiClock,
  useRecordedEvents,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';

useMemoryMongo();
const clock = useApiClock();
const events = useRecordedEvents();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

describe('§17.2 reference data', () => {
  it('any logged-in role reads departments, rooms, doctors, catalogue, settings', async () => {
    for (const token of [h.tokens.staff, h.tokens.m1, h.tokens.tech]) {
      expect((await get('/departments', token)).body.departments).toHaveLength(3);
    }
    expect((await get('/rooms', h.tokens.m1)).body.rooms.length).toBeGreaterThan(0);
    expect((await get('/doctors', h.tokens.m1)).body.doctors).toHaveLength(4);
    const cat = (await get('/tests/catalogue', h.tokens.tech)).body.tests;
    expect(cat.find((t: { key: string }) => t.key === 'MRI')).toMatchObject({
      category: 'RADIOLOGY',
      location: 'R-2',
    });
    expect((await get('/settings', h.tokens.staff)).body.settings).toMatchObject({
      maxWaitMinutes: 90,
    });
    expect((await get('/nope', h.tokens.staff)).status).toBe(404);
  });
});

describe('§17.3 triage preview and lookup', () => {
  it('preview returns the suggestion and saves nothing', async () => {
    const r = await post('/triage/preview', h.tokens.staff, {
      age: 30,
      chips: ['FEVER'],
      duration: '1–3 days',
      severity: 'Moderate',
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ suggestedBand: 'PRIORITY', llmStatus: 'SKIPPED', redFlags: [] });
    expect(r.body.reasons.length).toBeGreaterThan(0);
    expect(await Visit.countDocuments()).toBe(0);
    const bad = await post('/triage/preview', h.tokens.staff, {
      age: 30,
      chips: [],
      duration: 'x',
      severity: 'Mild',
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('lookup by phone: patient, recent visits, active today', async () => {
    expect((await get('/patients/lookup?phone=9811100001', h.tokens.staff)).body).toEqual({
      recentVisits: [],
      activeVisitsToday: [],
    });
    await registerViaApi(h.tokens.staff);
    const r = await get('/patients/lookup?phone=98111-00001', h.tokens.staff);
    expect(r.body.patient).toMatchObject({ name: 'Ramesh Kumar', phone: '9811100001' });
    expect(r.body.recentVisits).toHaveLength(1);
    expect(r.body.activeVisitsToday).toHaveLength(1);
    expect((await get('/patients/lookup?phone=123', h.tokens.staff)).status).toBe(400);
  });
});

describe('§17.4 / §17.5 visit actions', () => {
  it('search by token (also unpadded) and by phone', async () => {
    await registerViaApi(h.tokens.staff);
    expect((await get('/visits/search?q=M-001', h.tokens.staff)).body.results).toHaveLength(1);
    expect((await get('/visits/search?q=m-1', h.tokens.staff)).body.results).toHaveLength(1);
    expect(
      (await get('/visits/search?q=9811100001', h.tokens.staff)).body.results[0].patient.name,
    ).toBe('Ramesh Kumar');
    expect((await get('/visits/search?q=hello', h.tokens.staff)).body.results).toEqual([]);
  });

  it('band change needs a reason, is audited and emits visit:changed + queue:changed', async () => {
    const id = (await registerViaApi(h.tokens.staff)).body.visit._id;
    expect(
      (await post(`/visits/${id}/band`, h.tokens.staff, { band: 'URGENT', reason: '  ' })).status,
    ).toBe(400);
    await post('/queues/next', h.tokens.m1); // a doctor changes the band of their own patient
    events.length = 0;
    const r = await post(`/visits/${id}/band`, h.tokens.m1, {
      band: 'URGENT',
      reason: 'Vitals worse',
    });
    expect(r.body.visit.band).toBe('URGENT');
    expect(events.map((e) => e.event)).toEqual(['visit:changed', 'queue:changed']);
    expect(await AuditLog.findOne({ action: 'BAND_CHANGED' }).lean()).toMatchObject({
      reason: 'Vitals worse',
      details: { from: 'PRIORITY', to: 'URGENT' },
    });
    expect(
      (await post(`/visits/${id}/band`, h.tokens.m1, { band: 'URGENT', reason: 'again' })).status,
    ).toBe(400);
  });

  it('call specific needs a reason of ≥ 5 chars and is audited', async () => {
    await registerViaApi(h.tokens.staff);
    const id = (await registerViaApi(h.tokens.staff, { phone: '9811100002' })).body.visit._id;
    expect((await post(`/visits/${id}/call`, h.tokens.m1, { reason: 'abc' })).status).toBe(400);
    const r = await post(`/visits/${id}/call`, h.tokens.m1, { reason: 'Elderly, unwell' });
    expect(r.body.visit).toMatchObject({ status: 'CALLED', token: 'M-002' });
    expect(await AuditLog.findOne({ action: 'CALL_SPECIFIC' }).lean()).toMatchObject({
      reason: 'Elderly, unwell',
    });
    // E3: already has an active patient
    expect((await post('/queues/next', h.tokens.m1)).status).toBe(409);
  });

  it('queue order and estimates follow §7.2 / §7.7', async () => {
    await registerViaApi(h.tokens.staff, {
      phone: '9811100001',
      chips: ['COUGH'],
      duration: '<1 day',
      severity: 'Mild',
    });
    clock.set(at('10:10'));
    await registerViaApi(h.tokens.staff, {
      phone: '9811100002',
      finalBand: 'URGENT',
      changeReason: 'Breathless',
    });
    const q = (await get('/queues/M', h.tokens.staff)).body;
    expect(q.newLane.map((r: { token: string }) => r.token)).toEqual(['M-002', 'M-001']);
    expect(q.newLane[1]).toMatchObject({ ahead: 1, estimate: { kind: 'RANGE' } });
    await Roster.updateMany({}, { $set: { status: 'BREAK' } });
    const paused = (await get('/queues/M', h.tokens.staff)).body;
    expect(paused.counters.paused).toBe(true);
    expect(paused.newLane[1].estimate).toEqual({ kind: 'PAUSED' }); // E9
  });

  it('validation: bad ids, bodies and unknown tests', async () => {
    const id = (await registerViaApi(h.tokens.staff)).body.visit._id;
    expect((await post('/visits/123/start', h.tokens.m1)).status).toBe(404);
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    expect((await post(`/visits/${id}/order-tests`, h.tokens.m1, { tests: [] })).status).toBe(400);
    expect(
      (await post(`/visits/${id}/order-tests`, h.tokens.m1, { tests: [{ testKey: 'ECG' }] }))
        .status,
    ).toBe(400);
    expect(
      (await post(`/visits/${id}/refer`, h.tokens.m1, { targetDept: 'M', note: 'x' })).status,
    ).toBe(409); // E19
    expect((await post(`/visits/${id}/refer`, h.tokens.m1, { targetDept: 'N' })).status).toBe(400); // note required
    expect((await post(`/visits/${id}/complete`, h.tokens.m2)).status).toBe(403); // not their patient
  });
});

describe('§17.7 worklist order (§9.4)', () => {
  it('band first, then oldest order; filters by category and test', async () => {
    const order = async (
      phone: string,
      band: 'ROUTINE' | 'URGENT',
      at10: string,
      tests: string[],
    ) => {
      clock.set(at(at10));
      const body = band === 'URGENT' ? { finalBand: band, changeReason: 'Sick' } : {};
      const id = (await registerViaApi(h.tokens.staff, { phone, ...body })).body.visit._id;
      await post(`/visits/${id}/call`, h.tokens.m1, { reason: 'test order' });
      await post(`/visits/${id}/start`, h.tokens.m1);
      await post(`/visits/${id}/order-tests`, h.tokens.m1, {
        tests: tests.map((testKey) => ({ testKey })),
      });
      return id;
    };
    await order('9811100001', 'ROUTINE', '10:00', ['CBC', 'XRAY']);
    await order('9811100002', 'URGENT', '10:20', ['CBC']);
    const all = (await get('/tests/worklist', h.tokens.tech)).body.items;
    expect(all.map((i: { band: string; testKey: string }) => `${i.band}:${i.testKey}`)).toEqual([
      'URGENT:CBC',
      'PRIORITY:CBC',
      'PRIORITY:XRAY',
    ]);
    expect(all[0].waitingMinutes).toBe(0);
    expect(
      (await get('/tests/worklist?category=RADIOLOGY', h.tokens.tech)).body.items,
    ).toHaveLength(1);
    expect((await get('/tests/worklist?testKey=CBC', h.tokens.tech)).body.items).toHaveLength(2);
    expect(await TestOrder.countDocuments()).toBe(3);
  });
});

describe('§17.9 TV board', () => {
  it('last calls, next tokens per lane, break status; no names', async () => {
    await registerViaApi(h.tokens.staff, { name: 'Secret Name' });
    await registerViaApi(h.tokens.staff, { phone: '9811100002' });
    await post('/queues/next', h.tokens.m1);
    const tv = await get('/public/tv?dept=M,n');
    expect(tv.status).toBe(200);
    const m = tv.body.depts[0];
    expect(m).toMatchObject({
      dept: 'M',
      onBreak: false,
      nextUrgent: [],
      nextGeneral: ['M-002'],
      nextReview: [],
    });
    expect(tv.body.settings).toEqual({
      maxWaitMinutes: 90,
      reviewInterleave: 3,
      ttsOrder: ['hi', 'en'],
    });
    expect(m.lastCalls).toEqual([
      expect.objectContaining({
        token: 'M-001',
        roomCode: '101',
        roomName: 'Room 101',
        lane: 'NEW',
      }),
    ]);
    expect(tv.body.depts[1]).toMatchObject({ dept: 'N', onBreak: false, lastCalls: [] });
    expect(JSON.stringify(tv.body)).not.toContain('Secret');
    await Roster.updateMany({ date: DATE }, { $set: { status: 'BREAK' } });
    expect((await get('/public/tv?dept=M')).body.depts[0].onBreak).toBe(true); // E9
    expect((await get('/public/tv?dept=X')).status).toBe(400);
  });
});

describe('§17.9 rules', () => {
  it('GET /public/rules: no auth, EN + HI, numbers from Settings', async () => {
    await getSettings();
    await Settings.updateOne({}, { $set: { maxWaitMinutes: 75 } });
    const r = await get('/public/rules');
    expect(r.status).toBe(200);
    expect(r.body.rules).toHaveLength(10);
    const maxWait = r.body.rules.find((x: { key: string }) => x.key === 'MAX_WAIT');
    expect(maxWait.en.body).toContain('75 minutes');
    expect(maxWait.hi.body).toContain('75 मिनट');
  });
});
