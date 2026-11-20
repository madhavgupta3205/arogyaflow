// §17 additions for the Staff Desk (Prompt 5b, approved 2026-11-18):
// GET /queues/:dept `called[]` + counters, GET /roster/today `currentToken`,
// GET /visits/search `tests` / `preferredDoctorName` / recently EXPIRED visits,
// POST /visits/:id/check-in `slip`, and GET /visits/emergency/today.
// Public routes and public socket payloads must not gain personal data.
import { beforeEach, describe, expect, it } from 'vitest';
import { Visit } from '../models/Visit.js';
import { User } from '../models/User.js';
import { runHousekeeping } from '../services/housekeeping/housekeeping.js';
import {
  NEXT_DATE,
  at,
  get,
  plusMin,
  post,
  registerViaApi,
  registrationBody,
  setupApiHospital,
  useApiClock,
  useRecordedEvents,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';
import { Roster } from '../models/Roster.js';

useMemoryMongo();
const clock = useApiClock();
const events = useRecordedEvents();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

const PERSONAL = /Secret|9811100|"age"|"phone"|"gender"|"patient"/;

describe('GET /queues/:dept — called rows and counters', () => {
  it('lists CALLED visits with room and doctor, and counts called / in consult / available', async () => {
    await registerViaApi(h.tokens.staff, { name: 'Secret One' });
    await registerViaApi(h.tokens.staff, { name: 'Secret Two', phone: '9811100002' });
    await registerViaApi(h.tokens.staff, { name: 'Secret Three', phone: '9811100003' });

    const empty = (await get('/queues/M', h.tokens.staff)).body;
    expect(empty.called).toEqual([]);
    expect(empty.counters).toMatchObject({ called: 0, inConsult: 0, doctorsAvailable: 2 });

    clock.set(at('10:05'));
    const first = await post('/queues/next', h.tokens.m1);
    await post(`/visits/${first.body.visit._id}/start`, h.tokens.m1);
    await post('/queues/next', h.tokens.m2);

    const q = (await get('/queues/M', h.tokens.staff)).body;
    expect(q.newLane).toHaveLength(1);
    expect(q.called).toHaveLength(1);
    expect(q.called[0]).toMatchObject({
      status: 'CALLED',
      lane: 'NEW',
      roomCode: '102',
      roomName: 'Room 102',
      doctorName: 'Dr. M2',
      waitMinutes: 5,
      patient: { name: expect.stringMatching(/^Secret/) },
    });
    expect(q.called[0].calledAt).toBeTruthy();
    expect(q.counters).toMatchObject({
      newWaiting: 1,
      called: 1,
      inConsult: 1,
      doctorsAvailable: 0, // both BUSY
    });
    // Another dept sees nothing of Medicine's calls.
    expect((await get('/queues/N', h.tokens.staff)).body.called).toEqual([]);
  });

  it('public routes and public socket payloads still carry no personal data', async () => {
    const reg = await registerViaApi(h.tokens.staff, { name: 'Secret Name' });
    events.length = 0;
    await post('/queues/next', h.tokens.m1);
    const tv = await get('/public/tv?dept=M');
    expect(JSON.stringify(tv.body)).not.toMatch(PERSONAL);
    const card = await get(`/public/visit/${reg.body.visit.publicId}`);
    expect(card.status).toBe(200);
    expect(JSON.stringify(card.body)).not.toMatch(PERSONAL);
    const publicEvents = events.filter((e) =>
      e.rooms.some((r) => r.startsWith('dept:') || r.startsWith('visit:')),
    );
    expect(publicEvents.length).toBeGreaterThan(0);
    for (const e of publicEvents) expect(JSON.stringify(e.payload)).not.toMatch(PERSONAL);
  });
});

describe('GET /roster/today — current patient token', () => {
  it('shows the token of the doctor’s CALLED or IN_CONSULT patient, else null', async () => {
    await registerViaApi(h.tokens.staff);
    const before = (await get('/roster/today', h.tokens.staff)).body.roster;
    expect(before.every((r: { currentToken: unknown }) => r.currentToken === null)).toBe(true);

    const called = await post('/queues/next', h.tokens.m1);
    let roster = (await get('/roster/today', h.tokens.staff)).body.roster;
    const m1 = () =>
      roster.find((r: { doctorId: string }) => r.doctorId === h.m1.doctorId.toString());
    expect(m1()).toMatchObject({ currentToken: 'M-001', currentStatus: 'CALLED', status: 'BUSY' });

    await post(`/visits/${called.body.visit._id}/start`, h.tokens.m1);
    roster = (await get('/roster/today', h.tokens.staff)).body.roster;
    expect(m1()).toMatchObject({ currentToken: 'M-001', currentStatus: 'IN_CONSULT' });

    await post(`/visits/${called.body.visit._id}/complete`, h.tokens.m1, {});
    roster = (await get('/roster/today', h.tokens.staff)).body.roster;
    expect(m1()).toMatchObject({ currentToken: null, currentStatus: null });
  });
});

describe('Check-in support: search and the review slip', () => {
  async function visitWithTests(phone: string) {
    const reg = await registerViaApi(h.tokens.staff, { phone, name: 'Kamla Devi' });
    const id: string = reg.body.visit._id;
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${id}/start`, h.tokens.m1);
    const { orders } = (
      await post(`/visits/${id}/order-tests`, h.tokens.m1, {
        tests: [{ testKey: 'SUGAR' }, { testKey: 'XRAY' }],
      })
    ).body;
    return { id, orders: orders as { _id: string }[] };
  }

  it('search returns the tests and the preferred doctor’s name', async () => {
    const { id } = await visitWithTests('9811100004');
    const r = await get('/visits/search?q=9811100004', h.tokens.staff);
    const hit = r.body.results.find((x: { visit: { _id: string } }) => x.visit._id === id);
    expect(hit.visit.status).toBe('TESTS_PENDING');
    expect(hit.preferredDoctorName).toBe('Dr. M1');
    expect(hit.tests).toEqual([
      { testKey: 'SUGAR', status: 'ORDERED', locationCode: 'L-1' },
      { testKey: 'XRAY', status: 'ORDERED', locationCode: 'R-1' },
    ]);
  });

  it('search returns a review that EXPIRED within followUpLookbackDays, not older ones', async () => {
    const { id } = await visitWithTests('9811100005');
    const validUntil = (await Visit.findById(id).lean())!.reviewValidUntil!;
    await runHousekeeping(plusMin(validUntil, 1));
    expect(await Visit.findById(id).lean()).toMatchObject({
      status: 'COMPLETED',
      outcome: 'EXPIRED',
    });

    clock.set(plusMin(validUntil, 24 * 60)); // a day after it expired
    const r = await get('/visits/search?q=9811100005', h.tokens.staff);
    expect(r.body.results).toHaveLength(1);
    expect(r.body.results[0].visit).toMatchObject({ _id: id, outcome: 'EXPIRED' });
    expect(new Date(r.body.results[0].visit.reviewValidUntil).getTime()).toBe(validUntil.getTime());
    // Also by token.
    expect((await get('/visits/search?q=M-001', h.tokens.staff)).body.results).toHaveLength(1);

    clock.set(plusMin(validUntil, 61 * 24 * 60)); // past the 60-day lookback
    expect((await get('/visits/search?q=9811100005', h.tokens.staff)).body.results).toEqual([]);
  });

  it('a TREATED visit from an earlier day is still not returned', async () => {
    const reg = await registerViaApi(h.tokens.staff, { phone: '9811100006' });
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${reg.body.visit._id}/start`, h.tokens.m1);
    await post(`/visits/${reg.body.visit._id}/complete`, h.tokens.m1, {});
    clock.set(at('10:00', NEXT_DATE));
    expect((await get('/visits/search?q=9811100006', h.tokens.staff)).body.results).toEqual([]);
  });

  it('check-in returns the review slip: review token, preferred doctor, reservation; no band', async () => {
    const { id } = await visitWithTests('9811100007');
    await Visit.updateOne({ _id: id }, { $set: { status: 'REPORTS_READY' } });
    clock.set(at('10:00', NEXT_DATE));
    await Roster.create({ date: NEXT_DATE, doctorId: h.m1.doctorId, roomCode: '101' });
    const ci = await post(`/visits/${id}/check-in`, h.tokens.staff);
    expect(ci.status).toBe(200);
    expect(ci.body.slip).toMatchObject({
      token: 'MR-001',
      lane: 'REVIEW',
      deptCode: 'M',
      deptName: 'General Medicine',
      patientPath: `/p/${ci.body.visit.publicId}`,
      maxWaitMinutes: 90,
      preferredDoctorName: 'Dr. M1',
      estimate: { kind: 'NEXT' },
    });
    expect(new Date(ci.body.slip.reviewReservedUntil).getTime()).toBe(
      at('10:30', NEXT_DATE).getTime(),
    );
    expect(JSON.stringify(ci.body.slip)).not.toMatch(/PRIORITY|ROUTINE|URGENT|FEVER|Kamla/);
  });
});

describe('GET /visits/emergency/today', () => {
  const chest = { chips: ['CHEST_PAIN'], freeText: 'seene mein dard aur pasina', age: 55 };

  async function sendToEmergency(name: string, phone: string) {
    const body = await registrationBody(h.tokens.staff, { ...chest, name, phone });
    return post('/visits/emergency', h.tokens.staff, {
      patient: body.patient,
      deptCode: 'M',
      triageInput: body.triageInput,
      triageResult: body.triageResult,
      previewToken: body.previewToken,
    });
  }

  it('lists today’s redirected patients oldest first, with red flags and the staff name', async () => {
    await User.updateOne({ _id: h.staffUserId }, { $set: { name: 'Anita Sharma' } });
    // Yesterday's redirect is not listed today.
    clock.set(at('15:00', '2026-11-15'));
    await sendToEmergency('Old Case', '9811100010');

    clock.set(at('10:00'));
    expect((await sendToEmergency('Gurmeet Kaur', '9811100011')).status).toBe(201);
    clock.set(at('10:20'));
    expect((await sendToEmergency('Venkatasubramanian Raghunathan', '9811100012')).status).toBe(
      201,
    );
    // A normal registration is not a handoff.
    await registerViaApi(h.tokens.staff, { phone: '9811100013' });

    const r = await get('/visits/emergency/today', h.tokens.staff);
    expect(r.status).toBe(200);
    expect(r.body.items.map((i: { patient: { name: string } }) => i.patient.name)).toEqual([
      'Gurmeet Kaur',
      'Venkatasubramanian Raghunathan',
    ]);
    expect(r.body.items[0]).toMatchObject({
      deptCode: 'M',
      staffName: 'Anita Sharma',
      patient: { age: 55, gender: 'M' },
      redFlags: expect.arrayContaining(['CARDIAC']),
    });
    expect(new Date(r.body.items[0].at).getTime()).toBe(at('10:00').getTime());
  });

  it('is STAFF only and is not shadowed by /visits/:id', async () => {
    expect((await get('/visits/emergency/today')).status).toBe(401);
    expect((await get('/visits/emergency/today', h.tokens.m1)).status).toBe(403);
    expect((await get('/visits/emergency/today', h.tokens.tech)).status).toBe(403);
    expect((await get('/visits/emergency/today', h.tokens.staff)).body).toEqual({ items: [] });
  });
});
