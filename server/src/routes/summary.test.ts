// §17 GET /visits/:id/summary (§8A.12; Prompt 12: structured case history only).
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, istDateTime } from '../lib/date.js';
import { Patient } from '../models/Patient.js';
import { TestOrder } from '../models/TestOrder.js';
import { Visit } from '../models/Visit.js';
import { DATE, get, setupApiHospital, useApiClock, type ApiHospital } from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';

useMemoryMongo();
useApiClock();

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

const triage = {
  suggestedBand: 'ROUTINE' as const,
  confidence: 'HIGH' as const,
  llmStatus: 'SKIPPED' as const,
  duration: '1–3 days',
  severity: 'Mild',
  symptoms: ['HEADACHE'],
};

let seq = 0;
async function makeVisit(o: Record<string, unknown> & { daysAgo: number }) {
  const { daysAgo, ...rest } = o;
  const date = addDays(DATE, -daysAgo);
  const doc: Record<string, unknown> = {
    publicId: `pub${++seq}`,
    patientId: h.patientId,
    deptCode: 'N',
    lane: 'NEW',
    status: 'COMPLETED',
    outcome: 'TREATED',
    token: `N-${String(seq).padStart(3, '0')}`,
    date,
    band: 'ROUTINE',
    triage,
    arrivalAt: istDateTime(date, '09:30'),
    doctorId: h.n1.doctorId,
    consult: {
      chiefComplaint: 'Headache',
      notes: 'Exam normal',
      advice: 'Tab. Paracetamol 500 mg SOS',
    },
    ...rest,
  };
  return Visit.create(doc as never) as unknown as Promise<InstanceType<typeof Visit>>;
}

async function current() {
  return makeVisit({ daysAgo: 0, status: 'IN_CONSULT', outcome: undefined, consult: {} });
}

describe('GET /visits/:id/summary', () => {
  it('DOCTOR: the structured case history (facts), summary null, never stale', async () => {
    const past = await makeVisit({ daysAgo: 30 });
    await TestOrder.create({
      visitId: past._id,
      testKey: 'CT',
      category: 'RADIOLOGY',
      locationCode: 'R-2',
      token: past.token ?? 'N-001',
      status: 'ORDERED',
      orderedBy: h.n1.userId,
      orderedAt: past.arrivalAt,
    });
    const now = await current();
    const res = await get(`/visits/${now._id}/summary`, h.tokens.n1);
    expect(res.status).toBe(200);
    expect(res.body.firstVisit).toBe(false);
    expect(res.body.summary).toBeNull();
    expect(res.body.stale).toBe(false);
    expect(res.body.facts.counts).toMatchObject({ visits: 1, byDept: [{ dept: 'N', count: 1 }] });
    expect(res.body.facts.timeline[0]).toMatchObject({
      ref: 'V1',
      visitId: past._id.toString(),
      doctor: expect.any(String),
    });
    expect(res.body.facts.openItems).toEqual([
      expect.objectContaining({ kind: 'TEST_PENDING', ref: 'V1', testName: 'CT Scan' }),
    ]);
  });

  it('any doctor may read it (like History), not only the one in consult', async () => {
    await makeVisit({ daysAgo: 30 });
    const now = await current();
    expect((await get(`/visits/${now._id}/summary`, h.tokens.m1)).status).toBe(200);
  });

  it('E30 / AC28: first visit → firstVisit true, facts null', async () => {
    const now = await current();
    const res = await get(`/visits/${now._id}/summary`, h.tokens.n1);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ firstVisit: true, facts: null, summary: null, stale: false });
  });

  it('includes EXPIRED visits (Q1) and excludes NO_SHOW', async () => {
    const expired = await makeVisit({ daysAgo: 60, outcome: 'EXPIRED' });
    await makeVisit({ daysAgo: 40, outcome: 'NO_SHOW', consult: {} });
    const now = await current();
    const res = await get(`/visits/${now._id}/summary`, h.tokens.n1);
    expect(res.body.facts.timeline.map((e: { visitId: string }) => e.visitId)).toEqual([
      expired._id.toString(),
    ]);
    expect(res.body.facts.openItems.map((i: { kind: string }) => i.kind)).toEqual([
      'REVIEW_EXPIRED',
    ]);
  });

  it('§8A.4: the patient name and phone never appear in the response', async () => {
    await makeVisit({ daysAgo: 30 });
    const now = await current();
    await Patient.updateOne(
      { _id: h.patientId },
      { name: 'Venkatasubramanian Raghunathan', phone: '9876511003' },
    );
    const p = await Patient.findById(h.patientId).lean();
    const text = JSON.stringify((await get(`/visits/${now._id}/summary`, h.tokens.n1)).body);
    expect(text).not.toContain(p!.name);
    expect(text).not.toContain(p!.phone);
  });

  it('§8A.2 DOCTOR only: STAFF and TECHNICIAN 403, no token 401', async () => {
    const now = await current();
    expect((await get(`/visits/${now._id}/summary`, h.tokens.staff)).status).toBe(403);
    expect((await get(`/visits/${now._id}/summary`, h.tokens.tech)).status).toBe(403);
    expect((await get(`/visits/${now._id}/summary`)).status).toBe(401);
  });

  it('404 for an unknown or malformed id', async () => {
    expect((await get(`/visits/${new Types.ObjectId()}/summary`, h.tokens.n1)).status).toBe(404);
    expect((await get('/visits/nope/summary', h.tokens.n1)).status).toBe(404);
  });
});
