import { beforeAll, describe, expect, it } from 'vitest';
import { istDate, istDateTime } from '../lib/date.js';
import {
  Counter,
  Department,
  Doctor,
  Patient,
  Room,
  Roster,
  TestOrder,
  User,
  Visit,
} from '../models/index.js';
import { verifyPassword } from '../auth/password.js';
import { runTriage, type ChipKey, type Duration, type Severity } from '../services/triage/index.js';
import { useMemoryMongo } from '../test/memoryMongo.js';
import { STORY_PATIENTS } from './data/storyPatients.js';
import { TEST_CATALOGUE } from './data/testCatalogue.js';
import { ensureTodayRoster } from './roster.js';
import { seedDatabase, type SeedCounts } from './seedDatabase.js';
import { NEW_TOKEN_RE, REVIEW_TOKEN_RE } from './tokens.js';

useMemoryMongo({ resetEach: false });
const TODAY = '2026-11-16';
let counts: SeedCounts;

beforeAll(async () => {
  counts = await seedDatabase({ today: TODAY });
}, 60_000);

describe('seedDatabase', () => {
  it('creates the reference data from §5 and §24', async () => {
    expect(await Department.countDocuments()).toBe(3);
    expect(await Room.countDocuments()).toBe(13);
    expect(await Doctor.countDocuments()).toBe(6);
    expect(await User.countDocuments()).toBe(9);
    expect(await User.countDocuments({ role: 'STAFF' })).toBe(2);
    expect(await User.countDocuments({ role: 'TECHNICIAN' })).toBe(1);
    expect(await User.countDocuments({ role: 'DOCTOR', doctorId: { $exists: true } })).toBe(6);
    expect(await Patient.countDocuments()).toBe(18);
    expect(counts.patients).toBe(18);
  });

  it('every user logs in with demo1234', async () => {
    const users = await User.find().select('+passwordHash').lean();
    for (const u of users)
      expect(await verifyPassword('demo1234', u.passwordHash), u.email).toBe(true);
    expect(users.map((u) => u.email)).toEqual(
      expect.arrayContaining([
        'staff1@arogya.demo',
        'staff2@arogya.demo',
        'tech1@arogya.demo',
        'anil@arogya.demo',
        'neha@arogya.demo',
      ]),
    );
  });

  it('creates today’s default roster (§5.4) and does not duplicate it', async () => {
    const rows = await Roster.find({ date: TODAY })
      .populate<{ doctorId: { name: string } }>('doctorId')
      .lean();
    const map = Object.fromEntries(rows.map((r) => [r.doctorId.name, r.roomCode]));
    expect(map).toEqual({
      'Dr. Anil Sharma': '101',
      'Dr. Harpreet Kaur': '102',
      'Dr. Rajeev Singh': '103',
      'Dr. Simran Gill': '201',
      'Dr. Vikram Verma': '202',
      'Dr. Neha Mehta': '301',
    });
    expect(rows.every((r) => r.status === 'AVAILABLE' && r.newSinceReview === 0)).toBe(true);
    expect(await ensureTodayRoster(TODAY)).toBe(0);
    expect(await Roster.countDocuments({ date: TODAY })).toBe(6);
  });

  it('returning patients have 1–3 completed past visits', async () => {
    const story = new Set(STORY_PATIENTS.map((p) => p.phone));
    const returning = (await Patient.find().lean()).filter((p) => !story.has(p.phone));
    expect(returning).toHaveLength(15);
    for (const p of returning) {
      const visits = await Visit.find({ patientId: p._id }).lean();
      expect(visits.length, p.name).toBeGreaterThanOrEqual(1);
      expect(visits.length, p.name).toBeLessThanOrEqual(3);
      expect(visits.every((v) => v.status === 'COMPLETED' && v.date < TODAY)).toBe(true);
    }
  });

  it('story patients have 4–6 rich visits incl. referral, expired review, pending test (§8A.10)', async () => {
    for (const s of STORY_PATIENTS) {
      const p = await Patient.findOne({ phone: s.phone }).lean();
      const visits = await Visit.find({ patientId: p!._id }).lean();
      expect(visits.length, s.name).toBeGreaterThanOrEqual(4);
      expect(visits.length, s.name).toBeLessThanOrEqual(6);
      expect(visits.every((v) => v.consult?.notes && v.consult?.advice)).toBe(true);
    }
    const referred = await Visit.find({ outcome: 'REFERRED' }).lean();
    expect(referred).toHaveLength(1);
    const target = await Visit.findById(referred[0]!.referredToVisitId).lean();
    expect(referred[0]!.deptCode).toBe('M');
    expect(target!.deptCode).toBe('N');
    expect(target!.tags).toContain('REFERRAL');
    expect(String(target!.referredFromVisitId)).toBe(String(referred[0]!._id));
    expect(target!.token).toMatch(/^N-\d{3}$/);

    const expired = await Visit.find({ outcome: 'EXPIRED' }).lean();
    expect(expired).toHaveLength(1);
    expect(expired[0]!.reviewValidUntil!.getTime()).toBeLessThan(
      istDateTime(TODAY, '00:00').getTime(),
    );

    const pending = await TestOrder.find({ status: 'ORDERED' }).lean();
    expect(pending).toHaveLength(1);
    const pv = await Visit.findById(pending[0]!.visitId).lean();
    expect(pv!.status).toBe('TESTS_PENDING');
    expect(pv!.reviewValidUntil!.getTime()).toBeGreaterThan(istDateTime(TODAY, '00:00').getTime());

    expect(
      await TestOrder.countDocuments({
        status: 'COMPLETED',
        resultNote: { $exists: true, $ne: '' },
      }),
    ).toBeGreaterThan(5);
  });

  it('Gurpreet (45) is the Neurology story patient (§6.4)', async () => {
    const g = await Patient.findOne({ name: 'Gurpreet Singh' }).lean();
    expect(g!.age).toBe(45);
    expect(await Visit.countDocuments({ patientId: g!._id, deptCode: 'N' })).toBeGreaterThanOrEqual(
      3,
    );
  });

  it('tokens follow §12.1, publicIds follow §12.2, counters match', async () => {
    const visits = await Visit.find().lean();
    expect(visits).toHaveLength(counts.visits);
    for (const v of visits) {
      expect(v.token).toMatch(NEW_TOKEN_RE);
      expect(v.token!.startsWith(`${v.deptCode}-`)).toBe(true);
      if (v.lane === 'REVIEW') expect(v.reviewToken).toMatch(REVIEW_TOKEN_RE);
      expect(v.publicId).toHaveLength(10);
    }
    expect(new Set(visits.map((v) => v.publicId)).size).toBe(visits.length);
    // No duplicate token within a (date, dept)
    const keys = visits.map((v) => `${v.date}:${v.token}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(await Counter.countDocuments()).toBe(counts.counters);
    expect(await Counter.findById(`${visits[0]!.date}:${visits[0]!.deptCode}:NEW`)).not.toBeNull();
  });

  it('consults and reviewDate are backfilled (Prompt 13 review §16 additions)', async () => {
    const visits = await Visit.find().lean();
    for (const v of visits) {
      const lanes = v.consults.map((c) => c.lane);
      expect(lanes).toEqual(v.lane === 'REVIEW' ? ['NEW', 'REVIEW'] : ['NEW']);
      expect(v.consults[0]!.doctorId).toBeDefined();
      const last = v.consults.at(-1)!;
      expect(last.startAt).toEqual(v.consultStartAt);
      expect(last.endAt).toEqual(v.consultEndAt);
      if (v.lane === 'REVIEW') {
        expect(v.reviewDate).toBe(istDate(v.arrivalAt)); // the check-in day
        expect(v.consults[0]!.endAt.getTime()).toBeLessThan(v.arrivalAt.getTime());
      } else {
        expect(v.reviewDate).toBeUndefined();
      }
    }
    // Review tokens are unique per check-in day.
    const reviews = visits.filter((v) => v.reviewToken);
    expect(new Set(reviews.map((v) => `${v.reviewDate}:${v.reviewToken}`)).size).toBe(
      reviews.length,
    );
  });

  it('test orders use §9.1 keys and locations', async () => {
    const orders = await TestOrder.find().lean();
    for (const o of orders) {
      const cat = TEST_CATALOGUE[o.testKey as keyof typeof TEST_CATALOGUE];
      expect(cat, o.testKey).toBeDefined();
      expect(o.category).toBe(cat.category);
      expect(o.locationCode).toBe(cat.location);
    }
  });

  it('every test order carries its visit’s token from when it was ordered (§16 addition)', async () => {
    const orders = await TestOrder.find().lean();
    const visits = await Visit.find({ _id: { $in: orders.map((o) => o.visitId) } }).lean();
    const byId = new Map(visits.map((v) => [v._id.toString(), v]));
    expect(orders.length).toBeGreaterThan(0);
    // Seeded orders are all placed at the NEW-lane consult (T9).
    for (const o of orders) expect(o.token).toBe(byId.get(o.visitId.toString())!.token);
  });

  it('FOLLOW_UP tag only within the 60-day lookback in the same dept', async () => {
    const ram = await Patient.findOne({ name: 'Ram Prasad' }).lean(); // visits 150, 52, 12 days ago (M)
    const v = await Visit.find({ patientId: ram!._id }).sort({ date: 1 }).lean();
    expect(v.map((x) => x.tags.includes('FOLLOW_UP'))).toEqual([false, false, true]);
  });

  it('keeps historical createdAt timestamps', async () => {
    const v = await Visit.findOne().sort({ createdAt: 1 }).lean();
    expect(v!.createdAt!.getTime()).toBeLessThan(istDateTime(TODAY, '00:00').getTime());
  });

  it('seeded triage comes from the §8.4 pipeline (Prompt 3)', async () => {
    const visits = await Visit.find().populate<{ patientId: { age: number } }>('patientId').lean();
    for (const v of visits) {
      const t = v.triage;
      expect(t.reasons.length, String(v._id)).toBeGreaterThan(0);
      const expected = await runTriage({
        age: v.patientId.age,
        chips: t.chips as ChipKey[],
        ...(t.freeText ? { freeText: t.freeText } : {}),
        duration: t.duration as Duration,
        severity: t.severity as Severity,
      });
      expect(t).toMatchObject({
        suggestedBand: expected.suggestedBand,
        reasons: expected.reasons,
        confidence: expected.confidence,
        redFlags: expected.redFlags,
        symptoms: expected.symptoms,
        llmStatus: 'SKIPPED',
        changedByStaff: v.band !== expected.suggestedBand,
      });
    }
  });

  it('exactly 3 staff overrides, one per dept, each with a specific reason', async () => {
    const changed = await Visit.find({ 'triage.changedByStaff': true }).lean();
    expect(changed).toHaveLength(3);
    expect(new Set(changed.map((v) => v.deptCode))).toEqual(new Set(['M', 'O', 'N']));
    for (const v of changed) {
      expect(v.band).not.toBe(v.triage.suggestedBand);
      expect(v.triage.changeReason).toMatch(/^(Observed|Patient clarified)/);
    }
    expect(await Visit.countDocuments({ 'triage.changeReason': { $exists: true } })).toBe(3);
  });

  it('Gurpreet’s earlier-episode text raises no red flag', async () => {
    const v = await Visit.findOne({ 'triage.freeText': /daura jaisa/ }).lean();
    expect(v!.triage.redFlags).toEqual([]);
    expect(v!.band).toBe(v!.triage.suggestedBand);
  });
});
