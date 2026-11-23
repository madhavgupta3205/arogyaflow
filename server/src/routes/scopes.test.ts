import type { Types } from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../models/AuditLog.js';
import { Roster } from '../models/Roster.js';
import { Settings } from '../models/Settings.js';
import { Visit } from '../models/Visit.js';
import {
  DATE,
  get,
  patch,
  post,
  registerViaApi,
  setupApiHospital,
  useApiClock,
  useRecordedEvents,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';

useMemoryMongo();
useApiClock();
const events = useRecordedEvents();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

const rowOf = async (doctorId: Types.ObjectId) =>
  (await Roster.findOne({ date: DATE, doctorId }).lean())!._id.toString();

describe("roster: doctors change only their own status ('ownStatus')", () => {
  it('own status → 200, audited, roster:changed + queue:changed', async () => {
    const r = await patch(`/roster/${await rowOf(h.m1.doctorId)}`, h.tokens.m1, {
      status: 'BREAK',
    });
    expect(r.status).toBe(200);
    expect(r.body.roster.status).toBe('BREAK');
    expect(events.map((e) => e.event)).toEqual(['roster:changed', 'queue:changed']);
    expect(await AuditLog.findOne({ action: 'ROSTER_CHANGED' }).lean()).toMatchObject({
      details: { dept: 'M', from: { status: 'AVAILABLE' }, to: { status: 'BREAK' } },
    });
  });

  it("another doctor's row → 403; own room → 403", async () => {
    const other = await patch(`/roster/${await rowOf(h.m2.doctorId)}`, h.tokens.m1, {
      status: 'BREAK',
    });
    expect(other.status).toBe(403);
    const room = await patch(`/roster/${await rowOf(h.m1.doctorId)}`, h.tokens.m1, {
      roomCode: '102',
    });
    expect(room.status).toBe(403);
    expect((await Roster.findOne({ doctorId: h.m2.doctorId }).lean())!.status).toBe('AVAILABLE');
  });

  it('staff change any row and room; taken room → 409; BUSY by hand → 400; technician → 403', async () => {
    const id = await rowOf(h.n1.doctorId);
    expect((await patch(`/roster/${id}`, h.tokens.staff, { status: 'OFF_DUTY' })).status).toBe(200);
    expect((await patch(`/roster/${id}`, h.tokens.staff, { roomCode: '101' })).status).toBe(409);
    expect(
      (await patch(`/roster/${id}`, h.tokens.staff, { roomCode: '202' })).body.roster.roomCode,
    ).toBe('202');
    expect((await patch(`/roster/${id}`, h.tokens.staff, { status: 'BUSY' })).status).toBe(400);
    expect((await patch(`/roster/${id}`, h.tokens.tech, { status: 'BREAK' })).status).toBe(403);
  });

  it('status change while the doctor has a called patient → 409', async () => {
    await registerViaApi(h.tokens.staff);
    await post('/queues/next', h.tokens.m1);
    const r = await patch(`/roster/${await rowOf(h.m1.doctorId)}`, h.tokens.m1, {
      status: 'BREAK',
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('DOCTOR_HAS_ACTIVE_PATIENT');
  });

  it('GET /roster/today lists names and rooms', async () => {
    const r = await get('/roster/today', h.tokens.m1);
    expect(r.body.roster.map((x: { roomCode: string }) => x.roomCode)).toEqual([
      '101',
      '102',
      '301',
    ]);
    expect((await get('/roster/today', h.tokens.tech)).status).toBe(403);
  });
});

describe("band change: doctors only on their own CALLED / IN_CONSULT patient ('ownPatient')", () => {
  it("another dept's waiting patient → 403; band unchanged, nothing audited", async () => {
    const id = (await registerViaApi(h.tokens.staff, { dept: 'N' })).body.visit._id;
    const r = await post(`/visits/${id}/band`, h.tokens.m1, {
      band: 'URGENT',
      reason: 'Looks bad',
    });
    expect(r.status).toBe(403);
    expect((await Visit.findById(id).lean())!.band).toBe('PRIORITY');
    expect(await AuditLog.countDocuments({ action: 'BAND_CHANGED' })).toBe(0);
  });

  it('own dept but WAITING, or called by another doctor → 403', async () => {
    const id = (await registerViaApi(h.tokens.staff)).body.visit._id;
    const body = { band: 'URGENT', reason: 'Looks bad' };
    expect((await post(`/visits/${id}/band`, h.tokens.m1, body)).status).toBe(403);
    await post('/queues/next', h.tokens.m2);
    const r = await post(`/visits/${id}/band`, h.tokens.m1, body);
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('NOT_YOUR_PATIENT');
  });

  it('own CALLED and IN_CONSULT patient → 200', async () => {
    const id = (await registerViaApi(h.tokens.staff)).body.visit._id;
    await post('/queues/next', h.tokens.m1);
    expect(
      (await post(`/visits/${id}/band`, h.tokens.m1, { band: 'URGENT', reason: 'Looks bad' }))
        .status,
    ).toBe(200);
    await post(`/visits/${id}/start`, h.tokens.m1);
    const r = await post(`/visits/${id}/band`, h.tokens.m1, { band: 'ROUTINE', reason: 'Settled' });
    expect(r.status).toBe(200);
    expect(r.body.visit.band).toBe('ROUTINE');
  });

  it('staff keep full access: any waiting patient in any dept', async () => {
    const id = (await registerViaApi(h.tokens.staff, { dept: 'N' })).body.visit._id;
    const r = await post(`/visits/${id}/band`, h.tokens.staff, {
      band: 'URGENT',
      reason: 'Looks bad',
    });
    expect(r.status).toBe(200);
    expect(
      (await post(`/visits/${id}/band`, h.tokens.tech, { band: 'ROUTINE', reason: 'x' })).status,
    ).toBe(403);
  });
});

describe("stats / audit: doctors read their own dept only ('ownDept')", () => {
  beforeEach(async () => {
    await registerViaApi(h.tokens.staff, { finalBand: 'URGENT', changeReason: 'M reason' });
    await registerViaApi(h.tokens.staff, {
      dept: 'N',
      finalBand: 'URGENT',
      changeReason: 'N reason',
    });
  });

  it('doctor: own dept by default and on request; another dept → 403', async () => {
    const own = await get('/audit', h.tokens.m1);
    expect(own.status).toBe(200);
    expect(own.body.items.map((i: { reason: string }) => i.reason)).toEqual(['M reason']);
    expect((await get('/audit?dept=M', h.tokens.m1)).status).toBe(200);
    expect((await get('/audit?dept=N', h.tokens.m1)).status).toBe(403);
  });

  it('staff: every dept, filters and pagination', async () => {
    const all = await get('/audit', h.tokens.staff);
    expect(all.body).toMatchObject({ page: 1, limit: 50, total: 2 });
    expect((await get('/audit?dept=N', h.tokens.staff)).body.items[0].reason).toBe('N reason');
    expect((await get('/audit?action=REJOIN', h.tokens.staff)).body.total).toBe(0);
    const p2 = await get('/audit?limit=1&page=2', h.tokens.staff);
    expect(p2.body.items).toHaveLength(1);
    expect((await get('/audit?limit=500', h.tokens.staff)).status).toBe(400);
    expect((await get('/audit', h.tokens.tech)).status).toBe(403);
  });

  it('stats/today: a doctor gets only their own dept; staff any', async () => {
    expect((await get('/stats/today?dept=N', h.tokens.m1)).status).toBe(403);
    const own = await get('/stats/today', h.tokens.m1);
    expect(own.status).toBe(200);
    expect(own.body.dept).toBe('M');
    expect(own.body.byDept).toBeUndefined();
    const staff = await get('/stats/today?dept=N', h.tokens.staff);
    expect(staff.status).toBe(200);
    expect(staff.body.dept).toBe('N');
    expect((await get('/stats/today', h.tokens.tech)).status).toBe(403);
  });
});

describe("public visit: only that visit's status card ('ownLink')", () => {
  it('returns the allow-listed card and nothing personal', async () => {
    const reg = await registerViaApi(h.tokens.staff, { name: 'Kamla Devi', phone: '9811100009' });
    await registerViaApi(h.tokens.staff, { name: 'Other Person', phone: '9811100010' });
    const r = await get(`/public/visit/${reg.body.visit.publicId}`);
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(
      [
        'publicId',
        'token',
        'dept',
        'lane',
        'status',
        'outcome',
        'ahead',
        'almostTurn',
        'estimate',
        'room',
        'doctorName',
        'tests',
        'timeline',
        'reviewValidUntil',
        // §17 additions, Prompt 7
        'publicLane',
        'maxWaitMinutes',
        'rejoinUntil',
        'advice',
      ].sort(),
    );
    expect(r.body).toMatchObject({
      token: 'M-001',
      status: 'WAITING',
      ahead: 0,
      almostTurn: true,
      dept: { code: 'M' },
      publicLane: 'GENERAL',
      maxWaitMinutes: 90,
      rejoinUntil: null,
      advice: null,
    });
    const raw = JSON.stringify(r.body);
    for (const secret of [
      'Kamla',
      '9811100009',
      'Other Person',
      'M-002',
      'FEVER',
      'PRIORITY',
      'patientId',
      'triage',
    ]) {
      expect(raw).not.toContain(secret);
    }
  });

  it('almostTurn: ahead ≤ Settings almostTurnThreshold, only while WAITING (§11.5)', async () => {
    const publicIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      const reg = await registerViaApi(h.tokens.staff, { phone: `98111200${10 + i}` });
      publicIds.push(reg.body.visit.publicId);
    }
    const card = async (i: number) => (await get(`/public/visit/${publicIds[i]}`)).body;
    expect(await card(3)).toMatchObject({ ahead: 3, almostTurn: true });
    expect(await card(4)).toMatchObject({ ahead: 4, almostTurn: false });
    await Settings.updateOne({ _id: 'global' }, { $set: { almostTurnThreshold: 4 } });
    expect(await card(4)).toMatchObject({ ahead: 4, almostTurn: true });
    await post('/queues/next', h.tokens.m1);
    expect(await card(0)).toMatchObject({ status: 'CALLED', ahead: null, almostTurn: false });
  });

  it('shows the room and doctor once called', async () => {
    const reg = await registerViaApi(h.tokens.staff);
    await post('/queues/next', h.tokens.m1);
    const r = await get(`/public/visit/${reg.body.visit.publicId}`);
    expect(r.body).toMatchObject({ status: 'CALLED', room: { code: '101' }, doctorName: 'Dr. M1' });
  });

  it('unknown or malformed id → 404; a referred visit redirects to the new one (E26)', async () => {
    expect((await get('/public/visit/AAAAAAAAAA')).status).toBe(404);
    expect((await get('/public/visit/x')).status).toBe(404);
    const reg = await registerViaApi(h.tokens.staff);
    await post('/queues/next', h.tokens.m1);
    await post(`/visits/${reg.body.visit._id}/start`, h.tokens.m1);
    const ref = await post(`/visits/${reg.body.visit._id}/refer`, h.tokens.m1, {
      targetDept: 'N',
      note: 'Neuro opinion',
    });
    expect(ref.status).toBe(200);
    expect(ref.body.referral.token).toBe('N-001'); // §12.1: target dept's New sequence
    const r = await get(`/public/visit/${reg.body.visit.publicId}`);
    expect(r.body).toEqual({ redirectTo: ref.body.referral.publicId });
  });
});

describe('other role and dept checks', () => {
  it('doctors see only their own dept queue; technicians none', async () => {
    expect((await get('/queues/M', h.tokens.m1)).status).toBe(200);
    expect((await get('/queues/N', h.tokens.m1)).status).toBe(403);
    expect((await get('/queues/N', h.tokens.staff)).status).toBe(200);
    expect((await get('/queues/M', h.tokens.tech)).status).toBe(403);
    expect((await get('/queues/X', h.tokens.staff)).status).toBe(400);
  });

  it('GET /visits/:id includes history for doctors only (§4.2)', async () => {
    const first = await registerViaApi(h.tokens.staff);
    await Visit.updateOne(
      { _id: first.body.visit._id },
      { $set: { status: 'COMPLETED', outcome: 'TREATED' } },
    );
    const second = await registerViaApi(h.tokens.staff);
    const id = second.body.visit._id;
    const doc = await get(`/visits/${id}`, h.tokens.m1);
    expect(doc.body.history).toHaveLength(1);
    expect(doc.body.patient.name).toBe('Ramesh Kumar');
    const staff = await get(`/visits/${id}`, h.tokens.staff);
    expect(staff.status).toBe(200);
    expect(staff.body.history).toBeUndefined();
    expect((await get('/visits/not-an-id', h.tokens.staff)).status).toBe(404);
  });

  it('staff-only, doctor-only and technician-only actions reject other roles', async () => {
    const reg = await registerViaApi(h.tokens.staff);
    const id = reg.body.visit._id;
    expect((await post('/visits', h.tokens.m1, {})).status).toBe(403);
    expect((await post('/queues/next', h.tokens.staff)).status).toBe(403);
    expect((await post(`/visits/${id}/rejoin`, h.tokens.m1)).status).toBe(403);
    expect((await get('/tests/worklist', h.tokens.staff)).status).toBe(403);
    expect((await get('/visits/search?q=M-001', h.tokens.m1)).status).toBe(403);
    expect((await post('/queues/next', undefined)).status).toBe(401);
    expect((await get('/departments')).status).toBe(401);
  });
});
