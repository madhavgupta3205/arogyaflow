// §17 additions for the Doctor View (Prompt 6, approved 2026-11-18):
// GET /roster/today `currentVisitId` + `seenToday`, GET /queues/:dept rows `topReason`.
// Public routes and public socket payloads must not gain them.
import { beforeEach, describe, expect, it } from 'vitest';
import { seenTodayCount } from '../services/roster/index.js';
import {
  get,
  post,
  registerViaApi,
  setupApiHospital,
  useApiClock,
  useRecordedEvents,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';
import { AuditLog } from '../models/AuditLog.js';
import { istDateTime } from '../lib/date.js';

useMemoryMongo();
useApiClock();
const events = useRecordedEvents();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

type Row = { doctorId: string; currentVisitId: string | null; seenToday: number };
async function rowOf(doctor: 'm1' | 'm2') {
  const roster = (await get('/roster/today', h.tokens[doctor])).body.roster as Row[];
  return roster.find((r) => r.doctorId === h[doctor].doctorId.toString())!;
}

describe('seenTodayCount (pure)', () => {
  it('counts calls minus not-here minus the one still CALLED, never below 0', () => {
    expect(seenTodayCount({ calls: 0, notHere: 0, calledNow: 0 })).toBe(0);
    expect(seenTodayCount({ calls: 3, notHere: 1, calledNow: 0 })).toBe(2);
    expect(seenTodayCount({ calls: 3, notHere: 1, calledNow: 1 })).toBe(1);
    expect(seenTodayCount({ calls: 1, notHere: 1, calledNow: 1 })).toBe(0);
  });
});

describe('GET /roster/today — currentVisitId and seenToday', () => {
  it('follows the active visit and counts started consults', async () => {
    await registerViaApi(h.tokens.staff, { name: 'One' });
    await registerViaApi(h.tokens.staff, { name: 'Two', phone: '9811100002' });
    await registerViaApi(h.tokens.staff, { name: 'Three', phone: '9811100003' });

    expect(await rowOf('m1')).toMatchObject({ currentVisitId: null, seenToday: 0 });

    // Called, not started: active, not yet seen.
    const a = (await post('/queues/next', h.tokens.m1)).body.visit;
    expect(await rowOf('m1')).toMatchObject({ currentVisitId: a._id, seenToday: 0 });

    // Started: seen.
    await post(`/visits/${a._id}/start`, h.tokens.m1);
    expect(await rowOf('m1')).toMatchObject({ currentVisitId: a._id, seenToday: 1 });

    await post(`/visits/${a._id}/complete`, h.tokens.m1, { advice: 'Rest' });
    expect(await rowOf('m1')).toMatchObject({ currentVisitId: null, seenToday: 1 });

    // Not here: the call doesn't count.
    const b = (await post('/queues/next', h.tokens.m1)).body.visit;
    await post(`/visits/${b._id}/not-here`, h.tokens.m1);
    expect(await rowOf('m1')).toMatchObject({ currentVisitId: null, seenToday: 1 });

    // Call specific counts too; the other doctor is unaffected.
    const c = (await get('/queues/M', h.tokens.m1)).body.newLane[0];
    await post(`/visits/${c.id}/call`, h.tokens.m1, { reason: 'Elderly, frail' });
    await post(`/visits/${c.id}/start`, h.tokens.m1);
    expect(await rowOf('m1')).toMatchObject({ currentVisitId: c.id, seenToday: 2 });
    expect(await rowOf('m2')).toMatchObject({ currentVisitId: null, seenToday: 0 });
  });

  it('ignores entries from an earlier day', async () => {
    await AuditLog.create({
      at: istDateTime('2020-01-01', '10:00'),
      actorUserId: h.m1.userId,
      actorRole: 'DOCTOR',
      action: 'CALL_NEXT',
    });
    expect((await rowOf('m1')).seenToday).toBe(0);
  });
});

describe('GET /queues/:dept — topReason', () => {
  it('is the first triage reason of each row', async () => {
    await registerViaApi(h.tokens.staff, {
      name: 'Fever One',
      chips: ['FEVER'],
      duration: '1–3 days',
    });
    const q = (await get('/queues/M', h.tokens.m1)).body;
    expect(q.newLane).toHaveLength(1);
    const detail = (await get(`/visits/${q.newLane[0].id}`, h.tokens.m1)).body;
    expect(detail.visit.triage.reasons.length).toBeGreaterThan(0);
    expect(q.newLane[0].topReason).toBe(detail.visit.triage.reasons[0]);
  });

  it('public routes and public socket payloads gain none of the new fields', async () => {
    const reg = await registerViaApi(h.tokens.staff, { name: 'Secret Name' });
    events.length = 0;
    await post('/queues/next', h.tokens.m1);
    const NEW_FIELDS = /topReason|currentVisitId|seenToday/;
    expect(JSON.stringify((await get('/public/tv?dept=M')).body)).not.toMatch(NEW_FIELDS);
    expect(
      JSON.stringify((await get(`/public/visit/${reg.body.visit.publicId}`)).body),
    ).not.toMatch(NEW_FIELDS);
    for (const e of events) expect(JSON.stringify(e.payload)).not.toMatch(NEW_FIELDS);
  });
});
