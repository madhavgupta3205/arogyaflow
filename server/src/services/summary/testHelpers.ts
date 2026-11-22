// Builders for the pure summary tests (no Mongo).
import { Types } from 'mongoose';
import { istDateTime } from '../../lib/date.js';
import type { SourceTest, SourceVisit, SummarySettings, SummarySource } from './types.js';

export const NOW = istDateTime('2026-11-16', '10:00');
export const SETTINGS: SummarySettings = {
  summaryMaxVisits: 10,
  summaryLookbackDays: 365,
  summaryFieldCharLimit: 600,
};
export const DOCTOR_A = new Types.ObjectId();
export const DOCTOR_B = new Types.ObjectId();

/** A Date `days` before NOW at the given IST time. */
export function daysAgo(days: number, hhmm = '10:00'): Date {
  const d = new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  return istDateTime(date, hhmm);
}

export function visit(o: Partial<SourceVisit> = {}): SourceVisit {
  return {
    _id: new Types.ObjectId(),
    deptCode: 'M',
    lane: 'NEW',
    status: 'COMPLETED',
    outcome: 'TREATED',
    band: 'ROUTINE',
    arrivalAt: daysAgo(10),
    doctorId: DOCTOR_A,
    triage: { symptoms: ['FEVER'], redFlags: [] },
    consult: { chiefComplaint: 'Fever', notes: 'Temp 100F', advice: 'Tab. Paracetamol 650 mg SOS' },
    review: {},
    fusionStatus: 'NOT_APPLICABLE',
    ...o,
  };
}

export function order(v: SourceVisit, o: Partial<SourceTest> = {}): SourceTest {
  return {
    _id: new Types.ObjectId(),
    visitId: v._id,
    testKey: 'CBC',
    status: 'COMPLETED',
    orderedAt: v.arrivalAt,
    completedAt: new Date(v.arrivalAt.getTime() + 3_600_000),
    resultNote: 'Hb 13 g/dL',
    files: [{ originalName: 'cbc.pdf' }],
    ...o,
  };
}

export function source(
  others: SourceVisit[],
  tests: SourceTest[] = [],
  o: Partial<SummarySource> = {},
): SummarySource {
  return {
    patient: { age: 45, gender: 'M' },
    current: visit({
      status: 'IN_CONSULT',
      outcome: null,
      arrivalAt: NOW,
      deptCode: 'N',
      triage: { symptoms: ['HEADACHE'], redFlags: [], summaryEn: 'Headache for 3 days' },
      consult: {},
    }),
    others,
    tests,
    doctorNames: { [DOCTOR_A.toString()]: 'Dr. A', [DOCTOR_B.toString()]: 'Dr. B' },
    testNames: { CBC: 'Complete Blood Count', SUGAR: 'Blood Sugar', CT: 'CT Scan' },
    ...o,
  };
}
