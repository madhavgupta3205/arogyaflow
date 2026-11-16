import { Types } from 'mongoose';
import { afterEach, beforeEach } from 'vitest';
import { istDateTime } from '../lib/date.js';
import { Doctor } from '../models/Doctor.js';
import type { Band, DeptCode, DoctorStatus } from '../models/enums.js';
import { Patient } from '../models/Patient.js';
import { Room } from '../models/Room.js';
import { Roster } from '../models/Roster.js';
import type { Actor, TransitionCtx } from '../services/visits/common.js';
import { registerVisit, type TriageInput } from '../services/visits/register.js';
import { setEventSink, type OutboundEvent } from '../socket/events.js';

// Small, explicit hospital for state-machine tests (independent of the demo seed).
export const DATE = '2026-11-16';
export const NEXT_DATE = '2026-11-17';
export const at = (hhmm: string, date: string = DATE): Date => istDateTime(date, hhmm);
export const plusMin = (d: Date, m: number): Date => new Date(d.getTime() + m * 60_000);

export const staff: Actor = { userId: new Types.ObjectId(), role: 'STAFF' };
export const sys = (now: Date) => ({ now });
export const ctx = (actor: Actor, now: Date): TransitionCtx => ({ actor, now });

export function triage(band: Band = 'ROUTINE'): TriageInput {
  return {
    chips: [],
    duration: '1–3 days',
    severity: 'Moderate',
    symptoms: [],
    redFlags: [],
    reasons: [],
    suggestedBand: band,
    confidence: 'MEDIUM',
    llmStatus: 'SKIPPED',
    changedByStaff: false,
    ms: 0,
  } as TriageInput;
}

export interface Hospital {
  /** Medicine: two doctors in rooms 101/102 */
  m1: Actor & { doctorId: Types.ObjectId };
  m2: Actor & { doctorId: Types.ObjectId };
  /** Neurology: one doctor in 301 */
  n1: Actor & { doctorId: Types.ObjectId };
  /** Orthopaedics: one doctor (202), NOT rostered by default */
  o1: Actor & { doctorId: Types.ObjectId };
  patientId: Types.ObjectId;
}

async function makeDoctor(name: string, dept: DeptCode) {
  const d = await Doctor.create({ name, deptCode: dept });
  return { userId: new Types.ObjectId(), role: 'DOCTOR' as const, doctorId: d._id };
}

export async function setupHospital(date: string = DATE): Promise<Hospital> {
  await Room.insertMany(
    [
      ['101', 'M'],
      ['102', 'M'],
      ['301', 'N'],
      ['202', 'O'],
    ].map(([code, dept]) => ({
      code,
      name: `Room ${code}`,
      nameHi: `कमरा ${code}`,
      type: 'CONSULT',
      deptCode: dept,
      floor: 'Ground',
    })),
  );
  const h: Hospital = {
    m1: await makeDoctor('Dr. M1', 'M'),
    m2: await makeDoctor('Dr. M2', 'M'),
    n1: await makeDoctor('Dr. N1', 'N'),
    o1: await makeDoctor('Dr. O1', 'O'),
    patientId: (await Patient.create({ name: 'Test', age: 40, gender: 'F', phone: '9000000000' }))
      ._id,
  };
  await roster(date, h.m1, '101');
  await roster(date, h.m2, '102');
  await roster(date, h.n1, '301');
  return h;
}

export async function roster(
  date: string,
  doctor: { doctorId: Types.ObjectId },
  roomCode: string,
  status: DoctorStatus = 'AVAILABLE',
): Promise<void> {
  await Roster.create({ date, doctorId: doctor.doctorId, roomCode, status, newSinceReview: 0 });
}

export async function setStatus(
  doctor: { doctorId: Types.ObjectId },
  status: DoctorStatus,
  date: string = DATE,
): Promise<void> {
  await Roster.updateOne({ date, doctorId: doctor.doctorId }, { $set: { status } });
}

export async function rosterRow(doctor: { doctorId: Types.ObjectId }, date: string = DATE) {
  return Roster.findOne({ date, doctorId: doctor.doctorId }).lean();
}

/** Registers a NEW-lane visit (T1) at `when`. */
export function register(h: Hospital, dept: DeptCode, band: Band, when: Date) {
  return registerVisit(ctx(staff, when), {
    patientId: h.patientId,
    deptCode: dept,
    band,
    triage: triage(band),
  });
}

/** Installs a recording event sink for each test. */
export function useRecordedEvents(): OutboundEvent[] {
  const events: OutboundEvent[] = [];
  let prev: ReturnType<typeof setEventSink>;
  beforeEach(() => {
    events.length = 0;
    prev = setEventSink((e) => events.push(e));
  });
  afterEach(() => {
    setEventSink(prev);
  });
  return events;
}
