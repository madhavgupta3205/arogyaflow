import { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import { Patient } from '../../models/Patient.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import type { LeanVisit } from '../queue/queries.js';

export const HISTORY_LIMIT = 20;

/**
 * §17.5 GET /visits/:id — visit + patient + tests, and the patient's other visits
 * (history) only when `withHistory` (§4.2 "view patient history" is DOCTOR only).
 */
export async function getVisitDetail(id: string, withHistory: boolean) {
  if (!Types.ObjectId.isValid(id)) throw new HttpError(404, 'NOT_FOUND', 'Visit not found');
  const visit = await Visit.findById(id).lean<LeanVisit>();
  if (!visit) throw new HttpError(404, 'NOT_FOUND', 'Visit not found');
  const [patient, tests, history] = await Promise.all([
    Patient.findById(visit.patientId).lean(),
    TestOrder.find({ visitId: visit._id }).sort({ orderedAt: 1 }).lean(),
    withHistory
      ? Visit.find({ patientId: visit.patientId, _id: { $ne: visit._id } })
          .sort({ arrivalAt: -1 })
          .limit(HISTORY_LIMIT)
          .lean<LeanVisit[]>()
      : Promise.resolve(undefined),
  ]);
  let historyTests: unknown[] | undefined;
  if (history) {
    historyTests = await TestOrder.find({ visitId: { $in: history.map((h) => h._id) } }).lean();
  }
  return {
    visit,
    patient,
    tests,
    ...(history ? { history, historyTests } : {}),
  };
}

/**
 * §17.5 GET /visits/search?q= (STAFF): a 10-digit phone → that phone's visits that are
 * today's or still open (e.g. REPORTS_READY from an earlier day, for check-in);
 * otherwise a token (`M-043`, `NR-002`) among the same set. Newest first.
 */
export async function searchVisits(q: string, now: Date) {
  const today = istDate(now);
  const openOrToday = { $or: [{ date: today }, { status: { $ne: 'COMPLETED' } }] };
  const digits = q.replace(/[\s-]/g, '');
  let filter: Record<string, unknown>;
  if (/^\d{10}$/.test(digits)) {
    const patients = await Patient.find({ phone: digits }, { _id: 1 }).lean();
    filter = { patientId: { $in: patients.map((p) => p._id) }, ...openOrToday };
  } else {
    const token = q.trim().toUpperCase();
    if (!/^[MON]R?-\d{1,3}$/.test(token)) return [];
    const [prefix, num] = token.split('-') as [string, string];
    const full = `${prefix}-${num.padStart(3, '0')}`;
    filter = { $and: [{ $or: [{ token: full }, { reviewToken: full }] }, openOrToday] };
  }
  const visits = await Visit.find(filter).sort({ arrivalAt: -1 }).limit(20).lean<LeanVisit[]>();
  const patients = await Patient.find({ _id: { $in: visits.map((v) => v.patientId) } }).lean();
  const byId = new Map(patients.map((p) => [p._id.toString(), p]));
  return visits.map((v) => ({ visit: v, patient: byId.get(v.patientId.toString()) ?? null }));
}
