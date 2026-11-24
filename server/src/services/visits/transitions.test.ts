import { beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../../models/AuditLog.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import {
  at,
  ctx,
  plusMin,
  register,
  rosterRow,
  setStatus,
  setupHospital,
  staff,
  sys,
  triage,
  useRecordedEvents,
  type Hospital,
} from '../../test/visitFixtures.js';
import {
  getWaitEstimate,
  loadEmergencyHandoff,
  loadMissedList,
  recentConsultDurations,
} from '../queue/queries.js';
import { callNext, callSpecific, startConsult } from './call.js';
import type { Actor } from './common.js';
import { completeConsult, orderTests, refer } from './consult.js';
import { expireMissed, markNotHere, rejoin } from './missed.js';
import { redirectToEmergency, registerVisit } from './register.js';
import { checkInReview, expireReviews, markReportsReady } from './reviews.js';

useMemoryMongo();
const events = useRecordedEvents();
let h: Hospital;
beforeEach(async () => {
  h = await setupHospital();
});

const SUGAR = { testKey: 'SUGAR', category: 'LAB' as const, locationCode: 'L-1' };
const XRAY = { testKey: 'XRAY', category: 'RADIOLOGY' as const, locationCode: 'R-1' };

/** Registers a Medicine visit and takes it into consult with `doctor`. */
async function inConsult(when: Date, doctor: Actor = h.m1, dept: 'M' | 'N' = 'M') {
  const v = await register(h, dept, 'ROUTINE', when);
  await callSpecific(ctx(doctor, plusMin(when, 5)), v._id, 'test setup');
  return startConsult(ctx(doctor, plusMin(when, 6)), v._id);
}

async function reportsReady(when: Date, doctor: Actor = h.m1) {
  const v = await inConsult(when, doctor);
  await orderTests(ctx(doctor, plusMin(when, 10)), v._id, [SUGAR]);
  await TestOrder.updateMany({ visitId: v._id }, { $set: { status: 'COMPLETED' } });
  return (await markReportsReady(v._id))!;
}

describe('T1 / T2 — registration', () => {
  it('T1: WAITING in the NEW lane, daily token, arrivalAt = now, queue:changed', async () => {
    const a = await register(h, 'M', 'ROUTINE', at('09:30'));
    const b = await register(h, 'M', 'ROUTINE', at('09:31'));
    expect(a).toMatchObject({
      status: 'WAITING',
      lane: 'NEW',
      token: 'M-001',
      arrivalAt: at('09:30'),
      date: '2026-11-16',
    });
    expect(b.token).toBe('M-002');
    expect(a.publicId).toHaveLength(10);
    expect(events).toContainEqual(
      expect.objectContaining({ event: 'queue:changed', payload: { dept: 'M' } }),
    );
  });

  it('T1: writes BAND_CHANGED when staff confirm a different band than suggested', async () => {
    const v = await registerVisit(ctx(staff, at('09:30')), {
      patientId: h.patientId,
      deptCode: 'M',
      band: 'PRIORITY',
      triage: { ...triage('ROUTINE'), changedByStaff: true, changeReason: 'looks unwell' },
    });
    const log = await AuditLog.findOne({ action: 'BAND_CHANGED', visitId: v._id }).lean();
    expect(log).toMatchObject({
      reason: 'looks unwell',
      details: { from: 'ROUTINE', to: 'PRIORITY' },
    });
  });

  it('§8.9: a band change without a reason → 400, no visit, no token used', async () => {
    for (const changeReason of [undefined, '   ']) {
      await expect(
        registerVisit(ctx(staff, at('09:30')), {
          patientId: h.patientId,
          deptCode: 'M',
          band: 'PRIORITY',
          triage: { ...triage('ROUTINE'), changedByStaff: true, changeReason },
        }),
      ).rejects.toMatchObject({ status: 400, code: 'BAND_CHANGE_REASON_REQUIRED' });
    }
    expect(await Visit.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments()).toBe(0);
    expect((await register(h, 'M', 'ROUTINE', at('09:31'))).token).toBe('M-001');
  });

  it('E12: red flags kept in OPD without an override reason → 400, no visit', async () => {
    await expect(
      registerVisit(ctx(staff, at('09:30')), {
        patientId: h.patientId,
        deptCode: 'M',
        band: 'URGENT',
        triage: { ...triage('URGENT'), redFlags: ['CARDIAC'] },
        redFlagOverrideReason: '  ',
      }),
    ).rejects.toMatchObject({ status: 400, code: 'RED_FLAG_OVERRIDE_REASON_REQUIRED' });
    expect(await Visit.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments()).toBe(0);
  });

  it('E12: keep in OPD with a reason → WAITING (URGENT) and RED_FLAG_OVERRIDDEN with the reason', async () => {
    const v = await registerVisit(ctx(staff, at('09:30')), {
      patientId: h.patientId,
      deptCode: 'M',
      band: 'URGENT',
      triage: { ...triage('URGENT'), redFlags: ['CARDIAC'] },
      redFlagOverrideReason: 'Sweating from heat, ECG normal at desk',
    });
    expect(v).toMatchObject({ status: 'WAITING', band: 'URGENT', token: 'M-001' });
    const logs = await AuditLog.find({ visitId: v._id }).lean();
    expect(logs).toHaveLength(1); // no BAND_CHANGED: band = suggestion
    expect(logs[0]).toMatchObject({
      action: 'RED_FLAG_OVERRIDDEN',
      actorRole: 'STAFF',
      reason: 'Sweating from heat, ECG normal at desk',
      details: { redFlags: ['CARDIAC'], band: 'URGENT' },
    });
  });

  it('E12 + §8.9: override and a lower band → both audit entries, each with its own reason', async () => {
    const v = await registerVisit(ctx(staff, at('09:30')), {
      patientId: h.patientId,
      deptCode: 'M',
      band: 'PRIORITY',
      triage: {
        ...triage('URGENT'),
        redFlags: ['BITE'],
        changedByStaff: true,
        changeReason: 'Clinical judgement: old healed bite',
      },
      redFlagOverrideReason: 'Bite was three weeks ago',
    });
    const override = await AuditLog.findOne({
      visitId: v._id,
      action: 'RED_FLAG_OVERRIDDEN',
    }).lean();
    const change = await AuditLog.findOne({ visitId: v._id, action: 'BAND_CHANGED' }).lean();
    expect(override).toMatchObject({
      reason: 'Bite was three weeks ago',
      details: { redFlags: ['BITE'], band: 'PRIORITY' },
    });
    expect(change).toMatchObject({
      reason: 'Clinical judgement: old healed bite',
      details: { from: 'URGENT', to: 'PRIORITY' },
    });
  });

  it('T2: red-flag redirect → COMPLETED / EMERGENCY, no token, audited, in the handoff list', async () => {
    const v = await redirectToEmergency(ctx(staff, at('09:40')), {
      patientId: h.patientId,
      deptCode: 'M',
      triage: { ...triage('URGENT'), redFlags: ['chest_pain'] },
    });
    expect(v).toMatchObject({ status: 'COMPLETED', outcome: 'EMERGENCY', band: 'URGENT' });
    expect(v.token).toBeUndefined();
    expect(await AuditLog.countDocuments({ action: 'REDIRECT_EMERGENCY' })).toBe(1);
    expect((await loadEmergencyHandoff('2026-11-16')).map((x) => x.publicId)).toEqual([v.publicId]);
  });
});

describe('T4 — start consult', () => {
  it('sets consultStartAt; rejects WAITING visits and other doctors', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('10:00'));
    await expect(startConsult(ctx(h.m1, at('10:01')), v._id)).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    });
    await callNext(ctx(h.m1, at('10:02')));
    await expect(startConsult(ctx(h.m2, at('10:03')), v._id)).rejects.toMatchObject({
      code: 'NOT_YOUR_PATIENT',
    });
    const s = await startConsult(ctx(h.m1, at('10:03')), v._id);
    expect(s).toMatchObject({ status: 'IN_CONSULT', consultStartAt: at('10:03') });
  });
});

describe('T5 / T6 / T7 — missed and rejoin (§7.4)', () => {
  it('T5: Not here → MISSED, doctor freed, in the Missed list with a 30-min deadline', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('10:00'));
    await callNext(ctx(h.m1, at('10:01')));
    const m = await markNotHere(ctx(h.m1, at('10:04')), v._id);
    expect(m).toMatchObject({ status: 'MISSED', missedAt: at('10:04') });
    expect((await rosterRow(h.m1))?.status).toBe('AVAILABLE');
    expect(await AuditLog.countDocuments({ action: 'NOT_HERE' })).toBe(1);
    const list = await loadMissedList('M');
    expect(list[0]?.rejoinDeadline).toEqual(at('10:34'));
  });

  it('T6: rejoin within the window → WAITING, same lane and token, slot 2, tag, audit', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('10:00'));
    await callNext(ctx(h.m1, at('10:01')));
    await markNotHere(ctx(h.m1, at('10:04')), v._id);
    const r = await rejoin(ctx(staff, at('10:14')), v._id);
    expect(r).toMatchObject({
      status: 'WAITING',
      lane: 'NEW',
      token: 'M-001',
      rejoinCount: 1,
      rejoinPosition: 2,
      rejoinedAt: at('10:14'),
    });
    expect(r.tags).toContain('REJOINED');
    expect(r.doctorId).toBeUndefined();
    expect(await AuditLog.countDocuments({ action: 'REJOIN' })).toBe(1);
  });

  it('E13: missed twice → second miss is NO_SHOW', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('10:00'));
    await callNext(ctx(h.m1, at('10:01')));
    await markNotHere(ctx(h.m1, at('10:04')), v._id);
    await rejoin(ctx(staff, at('10:10')), v._id);
    await callNext(ctx(h.m1, at('10:11')));
    const second = await markNotHere(ctx(h.m1, at('10:14')), v._id);
    expect(second).toMatchObject({ status: 'COMPLETED', outcome: 'NO_SHOW' });
    await expect(rejoin(ctx(staff, at('10:15')), v._id)).rejects.toMatchObject({ status: 409 });
  });

  it('each waiting episode gets its own rejoin: NEW-lane miss + rejoin, then one review miss can still rejoin', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('09:00'));
    await callNext(ctx(h.m1, at('09:01')));
    await markNotHere(ctx(h.m1, at('09:04')), v._id);
    await rejoin(ctx(staff, at('09:10')), v._id); // NEW-lane rejoin used
    await callNext(ctx(h.m1, at('09:11')));
    await startConsult(ctx(h.m1, at('09:12')), v._id);
    await orderTests(ctx(h.m1, at('09:15')), v._id, [SUGAR]);
    await TestOrder.updateMany({ visitId: v._id }, { $set: { status: 'COMPLETED' } });
    await markReportsReady(v._id);

    const checkedIn = await checkInReview(ctx(staff, at('11:00')), v._id);
    expect(checkedIn).toMatchObject({ lane: 'REVIEW', rejoinCount: 0 });
    expect(checkedIn.rejoinPosition).toBeUndefined();
    expect(checkedIn.rejoinedAt).toBeUndefined();

    expect((await callNext(ctx(h.m1, at('11:01')))).called?.lane).toBe('REVIEW');
    const missed = await markNotHere(ctx(h.m1, at('11:04')), v._id);
    expect(missed.status).toBe('MISSED'); // not NO_SHOW: first miss of this episode
    const back = await rejoin(ctx(staff, at('11:10')), v._id);
    expect(back).toMatchObject({
      status: 'WAITING',
      lane: 'REVIEW',
      rejoinCount: 1,
      rejoinPosition: 2,
    });

    // The episode's limit still applies: a second review miss is NO_SHOW.
    await callNext(ctx(h.m1, at('11:11')));
    expect(await markNotHere(ctx(h.m1, at('11:14')), v._id)).toMatchObject({
      status: 'COMPLETED',
      outcome: 'NO_SHOW',
    });
  });

  it('E14: back after the window → rejoin refused; T7 expiry → NO_SHOW; re-register gets a new token', async () => {
    const v = await register(h, 'M', 'ROUTINE', at('10:00'));
    await callNext(ctx(h.m1, at('10:01')));
    await markNotHere(ctx(h.m1, at('10:04')), v._id);
    await expect(rejoin(ctx(staff, at('10:35')), v._id)).rejects.toMatchObject({
      code: 'REJOIN_WINDOW_EXPIRED',
    });
    expect(await expireMissed(sys(at('10:34')))).toBe(0); // exactly 30 min: still within
    expect(await expireMissed(sys(at('10:35')))).toBe(1);
    expect(await Visit.findById(v._id).lean()).toMatchObject({
      status: 'COMPLETED',
      outcome: 'NO_SHOW',
    });
    const again = await register(h, 'M', 'ROUTINE', at('10:40'));
    expect(again.token).toBe('M-002');
  });
});

describe('T8 / T9 / T11 — consult outcomes and tests', () => {
  it('T8: Complete → TREATED, consultEndAt, doctor freed, duration counted (§7.7)', async () => {
    const v = await inConsult(at('10:00'));
    const c = await completeConsult(ctx(h.m1, at('10:14')), v._id, { advice: 'rest' });
    expect(c).toMatchObject({ status: 'COMPLETED', outcome: 'TREATED', consultEndAt: at('10:14') });
    expect(c.consult?.advice).toBe('rest');
    expect((await rosterRow(h.m1))?.status).toBe('AVAILABLE');
    expect(await recentConsultDurations('M', 'NEW')).toEqual([8]);
  });

  it('T9: Order tests → TESTS_PENDING, orders created, validity +7 days, preferred doctor, doctor freed', async () => {
    const v = await inConsult(at('10:00'));
    const { visit, orders } = await orderTests(ctx(h.m1, at('10:10')), v._id, [SUGAR, XRAY]);
    expect(visit).toMatchObject({ status: 'TESTS_PENDING', consultEndAt: at('10:10') });
    expect(visit.reviewValidUntil).toEqual(new Date(at('10:10').getTime() + 7 * 86_400_000));
    expect(visit.preferredDoctorId?.equals(h.m1.doctorId)).toBe(true);
    expect(orders.map((o) => o.status)).toEqual(['ORDERED', 'ORDERED']);
    expect((await rosterRow(h.m1))?.status).toBe('AVAILABLE');
    expect(events.map((e) => e.event)).toContain('tests:changed');
  });

  it('T11 / E17: reports ready only when no order is still ORDERED; a cancelled order counts as done', async () => {
    const v = await inConsult(at('10:00'));
    await orderTests(ctx(h.m1, at('10:10')), v._id, [SUGAR, XRAY]);
    await TestOrder.updateOne(
      { visitId: v._id, testKey: 'SUGAR' },
      { $set: { status: 'COMPLETED' } },
    );
    expect(await markReportsReady(v._id)).toBeNull();
    await TestOrder.updateOne(
      { visitId: v._id, testKey: 'XRAY' },
      { $set: { status: 'CANCELLED', cancelReason: 'never came' } },
    );
    expect((await markReportsReady(v._id))?.status).toBe('REPORTS_READY');
  });
});

describe('T12 / T13 — review check-in and expiry', () => {
  it('T12: check-in → WAITING in REVIEW lane, review token, arrivalAt = now, reserved 30 min, audited', async () => {
    const v = await reportsReady(at('09:00'));
    const r = await checkInReview(ctx(staff, at('11:00')), v._id);
    expect(r).toMatchObject({
      status: 'WAITING',
      lane: 'REVIEW',
      reviewToken: 'MR-001',
      token: 'M-001',
      arrivalAt: at('11:00'),
    });
    expect(r.reviewReservedUntil).toEqual(at('11:30'));
    expect(await AuditLog.countDocuments({ action: 'CHECK_IN' })).toBe(1);
  });

  it('T12: preferred doctor OFF_DUTY at check-in → no reservation', async () => {
    const v = await reportsReady(at('09:00'));
    await setStatus(h.m1, 'OFF_DUTY');
    const r = await checkInReview(ctx(staff, at('11:00')), v._id);
    expect(r.reviewReservedUntil).toBeUndefined();
  });

  it('E16: check-in while tests are pending → 409 listing the pending tests', async () => {
    const v = await inConsult(at('09:00'));
    await orderTests(ctx(h.m1, at('09:10')), v._id, [SUGAR]);
    await expect(checkInReview(ctx(staff, at('11:00')), v._id)).rejects.toMatchObject({
      code: 'TESTS_PENDING',
      message: expect.stringContaining('SUGAR'),
    });
  });

  it('E15: check-in after review validity → 409 REVIEW_EXPIRED and the visit is EXPIRED', async () => {
    const v = await reportsReady(at('09:00'));
    const late = new Date(v.reviewValidUntil!.getTime() + 60_000);
    await expect(checkInReview(ctx(staff, late), v._id)).rejects.toMatchObject({
      code: 'REVIEW_EXPIRED',
    });
    expect(await Visit.findById(v._id).lean()).toMatchObject({
      status: 'COMPLETED',
      outcome: 'EXPIRED',
    });
  });

  it('T13 / E17: a test never done → TESTS_PENDING expires after validity', async () => {
    const v = await inConsult(at('09:00'));
    await orderTests(ctx(h.m1, at('09:10')), v._id, [XRAY]);
    const until = (await Visit.findById(v._id).lean())!.reviewValidUntil!;
    expect(await expireReviews(sys(until))).toBe(0);
    expect(await expireReviews(sys(new Date(until.getTime() + 1)))).toBe(1);
    expect(await Visit.findById(v._id).lean()).toMatchObject({
      status: 'COMPLETED',
      outcome: 'EXPIRED',
    });
  });
});

describe('T14 / T15 — review consult', () => {
  async function reviewInConsult() {
    const v = await reportsReady(at('09:00'));
    await checkInReview(ctx(staff, at('11:00')), v._id);
    const called = await callNext(ctx(h.m1, at('11:01')));
    expect(called.called?.lane).toBe('REVIEW'); // T14
    return startConsult(ctx(h.m1, at('11:02')), v._id);
  }

  it('§7.7: the first consult stays in NEW durations after check-in; the review adds a REVIEW one', async () => {
    // NEW consult 09:06 → tests ordered 09:10 (4 min) → check-in 11:00 → review consult 11:02.
    const v = await reportsReady(at('09:00'));
    expect(await recentConsultDurations('M', 'NEW')).toEqual([4]);
    const checkedIn = await checkInReview(ctx(staff, at('11:00')), v._id);
    expect(checkedIn.consultStartAt).toBeUndefined();
    expect(checkedIn.consultEndAt).toBeUndefined();
    expect(checkedIn.consults).toHaveLength(1); // never cleared by T12
    expect(await recentConsultDurations('M', 'NEW')).toEqual([4]);
    expect(await recentConsultDurations('M', 'REVIEW')).toEqual([]);

    await callNext(ctx(h.m1, at('11:01')));
    const started = await startConsult(ctx(h.m1, at('11:02')), v._id);
    expect(started.consultStartAt).toEqual(at('11:02'));
    // IN_CONSULT: no entry yet, so no negative (11:02 → 09:10) duration.
    expect(await recentConsultDurations('M', 'REVIEW')).toEqual([]);

    const done = await completeConsult(ctx(h.m1, at('11:05')), v._id);
    expect(await recentConsultDurations('M', 'REVIEW')).toEqual([3]);
    expect(await recentConsultDurations('M', 'NEW')).toEqual([4]);
    expect(done.consults).toEqual([
      { lane: 'NEW', startAt: at('09:06'), endAt: at('09:10'), doctorId: h.m1.doctorId },
      { lane: 'REVIEW', startAt: at('11:02'), endAt: at('11:05'), doctorId: h.m1.doctorId },
    ]);
  });

  it("§7.7: wait estimates read both lanes' consults, including first consults of reviewed visits", async () => {
    // Three NEW consults of 4 min each, all later checked in for review.
    const v = await reportsReady(at('09:00'), h.m1);
    const r1 = await reportsReady(at('09:20'), h.m2);
    const r2 = await reportsReady(at('09:40'), h.m2);
    await checkInReview(ctx(staff, at('11:00')), v._id);
    await callNext(ctx(h.m1, at('11:01')));
    await startConsult(ctx(h.m1, at('11:02')), v._id);
    await completeConsult(ctx(h.m1, at('11:10')), v._id); // REVIEW 8 min
    await checkInReview(ctx(staff, at('11:30')), r1._id);
    await checkInReview(ctx(staff, at('11:31')), r2._id);
    const waiting = [];
    for (const t of ['11:20', '11:21', '11:22'])
      waiting.push(await register(h, 'M', 'ROUTINE', at(t)));

    // NEW: 2 ahead × 4 min ÷ 2 doctors = 4 (the default 5 min if the first consults were lost).
    const w = await getWaitEstimate(waiting[2]!._id, at('11:40'));
    expect(w).toMatchObject({ ahead: 2, estimate: { kind: 'RANGE', estimate: 4 } });
    // REVIEW: 1 ahead × 8 min ÷ 2 doctors = 4.
    const r = await getWaitEstimate(r2._id, at('11:40'));
    expect(r).toMatchObject({ ahead: 1, estimate: { kind: 'RANGE', estimate: 4 } });
  });

  it('§7.7: recentConsultDurations skips end-before-start entries', async () => {
    const v = await inConsult(at('09:00')); // consultStartAt 09:06
    expect(await recentConsultDurations('M', 'NEW')).toEqual([]); // IN_CONSULT: no entry
    await completeConsult(ctx(h.m1, at('09:08')), v._id);
    await Visit.updateOne({ _id: v._id }, { $set: { 'consults.0.endAt': at('09:01') } });
    expect(await recentConsultDurations('M', 'NEW')).toEqual([]); // end < start
  });

  it('T15 complete: TREATED, notes saved on the review record', async () => {
    const v = await reviewInConsult();
    const c = await completeConsult(ctx(h.m1, at('11:05')), v._id, { notes: 'sugar normal' });
    expect(c).toMatchObject({ status: 'COMPLETED', outcome: 'TREATED' });
    expect(c.review?.notes).toBe('Review — 16 Nov, 11:05\nsugar normal');
  });

  it('E18: more tests during review → loop repeats, validity reset, new review token next check-in', async () => {
    const v = await reviewInConsult();
    const { visit } = await orderTests(ctx(h.m1, at('11:05')), v._id, [XRAY]);
    expect(visit.status).toBe('TESTS_PENDING');
    expect(visit.reviewValidUntil).toEqual(new Date(at('11:05').getTime() + 7 * 86_400_000));
    await TestOrder.updateMany(
      { visitId: v._id, status: 'ORDERED' },
      { $set: { status: 'COMPLETED' } },
    );
    await markReportsReady(v._id);
    const again = await checkInReview(ctx(staff, at('14:00')), v._id);
    expect(again.reviewToken).toBe('MR-002');
  });

  it('T15 refer from a review consult keeps the review check-in time as arrivalAt', async () => {
    const v = await reviewInConsult();
    const { referral } = await refer(ctx(h.m1, at('11:05')), v._id, { targetDept: 'N' });
    expect(referral.arrivalAt).toEqual(at('11:00'));
  });
});

describe('T10 — referral (§7.6)', () => {
  it('keeps the original arrivalAt; original REFERRED; new token, REFERRAL tag, links; band defaults to original', async () => {
    const v = await inConsult(at('09:00'));
    events.length = 0;
    const { original, referral, noDoctorOnDuty } = await refer(ctx(h.m1, at('09:30')), v._id, {
      targetDept: 'N',
      note: 'numbness',
    });
    expect(original).toMatchObject({
      status: 'COMPLETED',
      outcome: 'REFERRED',
      consultEndAt: at('09:30'),
    });
    expect(original.referredToVisitId?.equals(referral._id)).toBe(true);
    expect(original.consults).toEqual([
      { lane: 'NEW', startAt: at('09:06'), endAt: at('09:30'), doctorId: h.m1.doctorId },
    ]);
    expect(referral.consults).toEqual([]); // the referral copy starts with no consult
    expect(referral).toMatchObject({
      deptCode: 'N',
      lane: 'NEW',
      status: 'WAITING',
      token: 'N-001',
      band: 'ROUTINE',
    });
    expect(referral.arrivalAt).toEqual(at('09:00')); // original arrival, not 09:30
    expect(referral.tags).toEqual(['REFERRAL']);
    expect(referral.referredFromVisitId?.equals(v._id)).toBe(true);
    expect(referral.triage.suggestedBand).toBe('ROUTINE');
    expect(noDoctorOnDuty).toBe(false);
    expect((await rosterRow(h.m1))?.status).toBe('AVAILABLE');
    expect(events).toContainEqual(
      expect.objectContaining({ event: 'queue:changed', payload: { dept: 'N' } }),
    );
    expect(await AuditLog.countDocuments({ action: 'REFERRAL' })).toBe(1);
  });

  it('band is the doctor’s choice when given', async () => {
    const v = await inConsult(at('09:00'));
    const { referral } = await refer(ctx(h.m1, at('09:30')), v._id, {
      targetDept: 'N',
      band: 'PRIORITY',
    });
    expect(referral.band).toBe('PRIORITY');
  });

  it('E19: referral to the same dept is refused', async () => {
    const v = await inConsult(at('09:00'));
    await expect(refer(ctx(h.m1, at('09:30')), v._id, { targetDept: 'M' })).rejects.toMatchObject({
      code: 'SAME_DEPT_REFERRAL',
    });
    expect((await Visit.findById(v._id).lean())?.status).toBe('IN_CONSULT');
  });

  it('E20: target dept with no doctor on duty → still created, with the warning flag', async () => {
    const v = await inConsult(at('09:00'));
    const r = await refer(ctx(h.m1, at('09:30')), v._id, { targetDept: 'O' }); // o1 not rostered
    expect(r.noDoctorOnDuty).toBe(true);
    expect(r.referral.status).toBe('WAITING');
    await setStatus(h.n1, 'OFF_DUTY');
    const w = await inConsult(at('09:40'));
    expect((await refer(ctx(h.m1, at('10:00')), w._id, { targetDept: 'N' })).noDoctorOnDuty).toBe(
      true,
    );
  });
});

describe('getWaitEstimate — §7.7 on real data', () => {
  it('counts patients ahead in the same lane over AVAILABLE/BUSY doctors', async () => {
    await register(h, 'M', 'ROUTINE', at('10:00'));
    await register(h, 'M', 'ROUTINE', at('10:01'));
    const third = await register(h, 'M', 'ROUTINE', at('10:02'));
    const e = await getWaitEstimate(third._id, at('10:05'));
    // ahead 2, default 5 min NEW, 2 doctors → ceil(5) = 5 → [round5(4), round5(6.5)] = [5, 5]
    expect(e).toEqual({ ahead: 2, estimate: { kind: 'RANGE', estimate: 5, min: 5, max: 5 } });
    const first = await Visit.findOne({ token: 'M-001' }).lean();
    expect((await getWaitEstimate(first!._id, at('10:05')))?.estimate).toEqual({ kind: 'NEXT' });
  });
});
