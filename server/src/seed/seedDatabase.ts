import { Types } from 'mongoose';
import { nanoid } from 'nanoid';
import { hashPassword } from '../auth/password.js';
import { addDays, istDate, istDateTime } from '../lib/date.js';
import {
  Counter,
  Department,
  Doctor,
  Patient,
  Room,
  TestOrder,
  User,
  Visit,
  getSettings,
  type Band,
  type DeptCode,
  type Lane,
} from '../models/index.js';
import { runTriage, type TriageResult } from '../services/triage/index.js';
import { DEPARTMENTS } from './data/departments.js';
import { DOCTORS } from './data/doctors.js';
import { RETURNING_PATIENTS } from './data/returningPatients.js';
import { ROOMS } from './data/rooms.js';
import { STORY_PATIENTS } from './data/storyPatients.js';
import { TEST_CATALOGUE } from './data/testCatalogue.js';
import type { NotesSpec, PatientSpec, TestSpec, VisitSpec } from './data/types.js';
import { DEMO_PASSWORD, NON_DOCTOR_USERS } from './data/users.js';
import { ensureTodayRoster } from './roster.js';
import { SeedTokenAllocator } from './tokens.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Small deterministic PRNG so the seed is reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SeedDoctor {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  deptCode: DeptCode;
  room: string;
}

interface Ctx {
  today: string;
  reviewValidityDays: number;
  followUpLookbackDays: number;
  techUserId: Types.ObjectId;
  doctors: SeedDoctor[];
  tokens: SeedTokenAllocator;
  rand: () => number;
  visits: Record<string, unknown>[];
  orders: Record<string, unknown>[];
  /** Triage suggestion per visit spec, computed by the real pipeline (§8.4). */
  triages: Map<VisitSpec, TriageResult>;
}

export interface SeedCounts {
  departments: number;
  rooms: number;
  doctors: number;
  users: number;
  roster: number;
  patients: number;
  visits: number;
  testOrders: number;
  counters: number;
}

function pickDoctor(ctx: Ctx, dept: DeptCode, name?: string): SeedDoctor {
  const pool = ctx.doctors.filter((d) => (name ? d.name === name : d.deptCode === dept));
  const doc = pool[Math.floor(ctx.rand() * pool.length)];
  if (!doc || doc.deptCode !== dept) throw new Error(`No doctor ${name ?? ''} in dept ${dept}`);
  return doc;
}

function minutes(ctx: Ctx, lo: number, hi: number): number {
  return (lo + Math.floor(ctx.rand() * (hi - lo + 1))) * MIN;
}

interface ConsultArgs {
  patientId: Types.ObjectId;
  dept: DeptCode;
  doctor: SeedDoctor;
  date: string;
  arrivalAt: Date;
  calledAt: Date;
  band: Band;
  triage: Record<string, unknown>;
  tags: string[];
  consult: NotesSpec;
  tests?: TestSpec[];
  review?: VisitSpec['review'];
  expired?: boolean;
  referredFromVisitId?: Types.ObjectId;
}

/** Builds one past visit (+ its test orders) and derives status/outcome from the spec. */
function buildVisit(ctx: Ctx, a: ConsultArgs): Record<string, unknown> {
  const _id = new Types.ObjectId();
  const consultStartAt = new Date(a.calledAt.getTime() + 2 * MIN);
  const consultEndAt = new Date(consultStartAt.getTime() + minutes(ctx, 4, 8));
  const visit: Record<string, unknown> = {
    _id,
    publicId: nanoid(10), // PRD §12.2
    patientId: a.patientId,
    deptCode: a.dept,
    lane: 'NEW' as Lane,
    status: 'COMPLETED',
    outcome: 'TREATED',
    token: ctx.tokens.next(a.date, a.dept, 'NEW'),
    date: a.date,
    band: a.band,
    tags: a.tags,
    triage: a.triage,
    arrivalAt: a.arrivalAt,
    calledAt: a.calledAt,
    consultStartAt,
    consultEndAt,
    // Approved §16 addition: one entry per ended consult (a review adds its own below).
    consults: [
      { lane: 'NEW', startAt: consultStartAt, endAt: consultEndAt, doctorId: a.doctor._id },
    ],
    doctorId: a.doctor._id,
    roomCode: a.doctor.room,
    rejoinCount: 0,
    consult: a.consult,
    review: {},
    fusionStatus: 'NOT_APPLICABLE',
    isSimulated: false,
    createdAt: a.arrivalAt,
    updatedAt: consultEndAt,
    ...(a.referredFromVisitId ? { referredFromVisitId: a.referredFromVisitId } : {}),
  };

  const tests = a.tests ?? [];
  if (tests.length === 0) {
    ctx.visits.push(visit);
    return visit;
  }

  const reviewValidUntil = new Date(consultEndAt.getTime() + ctx.reviewValidityDays * DAY);
  visit.reviewValidUntil = reviewValidUntil;
  visit.preferredDoctorId = a.doctor._id;

  for (const t of tests) {
    const cat = TEST_CATALOGUE[t.key];
    const completedAt = new Date(consultEndAt.getTime() + (cat.category === 'LAB' ? 2 : 4) * HOUR);
    ctx.orders.push({
      visitId: _id,
      testKey: t.key,
      category: cat.category,
      locationCode: cat.location,
      token: visit.token,
      status: t.pending ? 'ORDERED' : 'COMPLETED',
      orderedBy: a.doctor.userId,
      orderedAt: consultEndAt,
      ...(t.note ? { note: t.note } : {}),
      files: [],
      ...(t.pending ? {} : { completedBy: ctx.techUserId, completedAt, resultNote: t.resultNote }),
    });
  }

  const now = istDateTime(ctx.today, '00:00');
  if (tests.some((t) => t.pending)) {
    if (reviewValidUntil <= now)
      throw new Error('Pending-test visit must still be within review validity');
    visit.status = 'TESTS_PENDING';
    delete visit.outcome;
  } else if (a.review) {
    // Patient came back (T12) and was seen in the Review lane (T15).
    const reviewDate = addDays(a.date, a.review.daysAfter);
    const checkIn = istDateTime(reviewDate, a.review.time);
    const called = new Date(checkIn.getTime() + minutes(ctx, 5, 20));
    const start = new Date(called.getTime() + 2 * MIN);
    const end = new Date(start.getTime() + minutes(ctx, 2, 4));
    Object.assign(visit, {
      lane: 'REVIEW',
      reviewToken: ctx.tokens.next(reviewDate, a.dept, 'REVIEW'),
      reviewDate,
      arrivalAt: checkIn, // REVIEW: check-in time (§16)
      calledAt: called,
      consultStartAt: start,
      consultEndAt: end,
      consults: [
        ...(visit.consults as unknown[]),
        { lane: 'REVIEW', startAt: start, endAt: end, doctorId: a.doctor._id },
      ],
      review: { notes: a.review.notes, advice: a.review.advice },
      updatedAt: end,
    });
  } else if (a.expired) {
    if (reviewValidUntil > now) throw new Error('Expired review must be past its validity');
    visit.outcome = 'EXPIRED';
    visit.updatedAt = reviewValidUntil;
  } else {
    throw new Error('Visit with completed tests needs review or expired');
  }
  ctx.visits.push(visit);
  return visit;
}

function seedPatient(ctx: Ctx, spec: PatientSpec): Record<string, unknown> {
  const patientId = new Types.ObjectId();
  const history: { dept: DeptCode; date: string }[] = [];
  const sorted = [...spec.visits].sort((x, y) => y.daysAgo - x.daysAgo);
  const first = sorted[0];
  if (!first) throw new Error(`Patient ${spec.name} has no visits`);

  for (const v of sorted) {
    const date = addDays(ctx.today, -v.daysAgo);
    const lookbackStart = addDays(date, -ctx.followUpLookbackDays);
    const followUp = history.some(
      (h) => h.dept === v.dept && h.date >= lookbackStart && h.date < date,
    );
    const arrivalAt = istDateTime(date, v.time);
    const doctor = pickDoctor(ctx, v.dept, v.doctor);
    const suggestion = ctx.triages.get(v);
    if (!suggestion) throw new Error(`No triage computed for ${spec.name}`);
    // The seeded band is the staff-confirmed final band (§8.9). It must match the
    // suggestion unless the spec records a staff override with its reason.
    const changedByStaff = suggestion.suggestedBand !== v.band;
    if (changedByStaff !== !!v.changeReason)
      throw new Error(
        `${spec.name} (${v.daysAgo}d): band ${v.band} vs suggested ${suggestion.suggestedBand}` +
          (changedByStaff ? ' needs a changeReason' : ' has a changeReason but no change'),
      );
    const triage = {
      ...suggestion,
      changedByStaff,
      ...(v.changeReason ? { changeReason: v.changeReason } : {}),
    };
    const source = buildVisit(ctx, {
      patientId,
      dept: v.dept,
      doctor,
      date,
      arrivalAt,
      calledAt: new Date(arrivalAt.getTime() + minutes(ctx, 10, 35)),
      band: v.band,
      triage,
      tags: followUp ? ['FOLLOW_UP'] : [],
      consult: v.consult,
      ...(v.tests ? { tests: v.tests } : {}),
      ...(v.review ? { review: v.review } : {}),
      ...(v.expired ? { expired: v.expired } : {}),
    });
    history.push({ dept: v.dept, date });

    if (v.referTo) {
      // §7.6: new visit in target dept, new token in its New sequence, keeps original arrivalAt.
      const r = v.referTo;
      const target = buildVisit(ctx, {
        patientId,
        dept: r.dept,
        doctor: pickDoctor(ctx, r.dept, r.doctor),
        date,
        arrivalAt,
        calledAt: new Date((source.consultEndAt as Date).getTime() + minutes(ctx, 15, 40)),
        band: r.band ?? v.band,
        triage,
        tags: ['REFERRAL'],
        consult: r.consult,
        ...(r.tests ? { tests: r.tests } : {}),
        ...(r.review ? { review: r.review } : {}),
        ...(r.expired ? { expired: r.expired } : {}),
        referredFromVisitId: source._id as Types.ObjectId,
      });
      source.outcome = 'REFERRED';
      source.referredToVisitId = target._id;
      history.push({ dept: r.dept, date });
    }
  }

  return {
    _id: patientId,
    name: spec.name,
    age: spec.age,
    gender: spec.gender,
    phone: spec.phone,
    createdAt: istDateTime(addDays(ctx.today, -first.daysAgo), first.time),
  };
}

/**
 * Inserts all demo data (PRD §24, §8A.10) into an EMPTY database on the current
 * mongoose connection. The CLI (seed.ts) drops the database first.
 */
export async function seedDatabase(opts: { today?: string } = {}): Promise<SeedCounts> {
  const today = opts.today ?? istDate();
  const settings = await getSettings();

  await Department.insertMany(DEPARTMENTS);
  await Room.insertMany(ROOMS);

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const doctors: SeedDoctor[] = [];
  for (const d of DOCTORS) {
    const doctorId = new Types.ObjectId();
    const user = await User.create({
      email: d.email,
      passwordHash,
      role: 'DOCTOR',
      name: d.name,
      doctorId,
    });
    await Doctor.create({ _id: doctorId, name: d.name, deptCode: d.deptCode, userId: user._id });
    doctors.push({
      _id: doctorId,
      userId: user._id,
      name: d.name,
      deptCode: d.deptCode,
      room: d.defaultRoom,
    });
  }
  const others = await User.insertMany(NON_DOCTOR_USERS.map((u) => ({ ...u, passwordHash })));
  const tech = others.find((u) => u.role === 'TECHNICIAN');
  if (!tech) throw new Error('Seed needs a technician user');

  const roster = await ensureTodayRoster(today);

  const ctx: Ctx = {
    today,
    reviewValidityDays: settings.reviewValidityDays,
    followUpLookbackDays: settings.followUpLookbackDays,
    techUserId: tech._id,
    doctors,
    tokens: new SeedTokenAllocator(),
    rand: mulberry32(20261116),
    visits: [],
    orders: [],
    triages: new Map(),
  };
  const specs = [...RETURNING_PATIENTS, ...STORY_PATIENTS];
  for (const p of specs)
    for (const v of p.visits)
      ctx.triages.set(
        v,
        await runTriage({
          age: p.age,
          chips: v.chips,
          ...(v.freeText ? { freeText: v.freeText } : {}),
          duration: v.duration,
          severity: v.severity,
        }),
      );
  const patients = specs.map((p) => seedPatient(ctx, p));

  await Patient.insertMany(patients);
  await Visit.insertMany(ctx.visits);
  await TestOrder.insertMany(ctx.orders);
  const counters = [...ctx.tokens.seqs].map(([_id, seq]) => ({ _id, seq }));
  await Counter.insertMany(counters);

  return {
    departments: DEPARTMENTS.length,
    rooms: ROOMS.length,
    doctors: doctors.length,
    users: doctors.length + others.length,
    roster,
    patients: patients.length,
    visits: ctx.visits.length,
    testOrders: ctx.orders.length,
    counters: counters.length,
  };
}
