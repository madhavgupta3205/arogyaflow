import { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import { Doctor } from '../../models/Doctor.js';
import { Patient } from '../../models/Patient.js';
import { getSettings } from '../../models/Settings.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { pickFusionPair } from '../fusion/pair.js';
import type { LeanVisit } from '../queue/queries.js';
import { MS_PER_MINUTE } from '../queue/types.js';

export const HISTORY_LIMIT = 20;

/**
 * §17.5 GET /visits/:id — visit + patient + tests, and the patient's other visits
 * (history) only when `withHistory` (§4.2 "view patient history" is DOCTOR only).
 * §17 addition (Prompt 10): `fusionSources`, the MRI and PET files the fusion uses (§9.5),
 * so the viewer shows exactly the fused pair; null when there is no pair (E22). When READY
 * these are the files stored with the result (`fusion.sources`), never a newer upload;
 * otherwise the current pair (the one PENDING is fusing / a re-run would use).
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
    fusionSources:
      visit.fusionStatus === 'READY' && visit.fusion?.sources
        ? visit.fusion.sources
        : pickFusionPair(tests),
    ...(history ? { history, historyTests } : {}),
  };
}

/**
 * §17.5 GET /visits/search?q= (STAFF): a 10-digit phone → that phone's visits that are
 * today's or still open (e.g. REPORTS_READY from an earlier day, for check-in);
 * otherwise a token (`M-043`, `NR-002`) among the same set. Newest first.
 *
 * §17 additions (Prompt 5b, for §11.2c Check-in): visits that expired (COMPLETED /
 * EXPIRED) with `reviewValidUntil` within `followUpLookbackDays` are also returned, and
 * each result carries its `tests` and the `preferredDoctorName`.
 */
export async function searchVisits(q: string, now: Date) {
  const today = istDate(now);
  const s = await getSettings();
  const expiredSince = new Date(now.getTime() - s.followUpLookbackDays * 24 * 60 * MS_PER_MINUTE);
  const shown = {
    $or: [
      { date: today },
      { status: { $ne: 'COMPLETED' } },
      { status: 'COMPLETED', outcome: 'EXPIRED', reviewValidUntil: { $gte: expiredSince } },
    ],
  };
  const digits = q.replace(/[\s-]/g, '');
  let filter: Record<string, unknown>;
  if (/^\d{10}$/.test(digits)) {
    const patients = await Patient.find({ phone: digits }, { _id: 1 }).lean();
    filter = { patientId: { $in: patients.map((p) => p._id) }, ...shown };
  } else {
    const token = q.trim().toUpperCase();
    if (!/^[MON]R?-\d{1,3}$/.test(token)) return [];
    const [prefix, num] = token.split('-') as [string, string];
    const full = `${prefix}-${num.padStart(3, '0')}`;
    filter = { $and: [{ $or: [{ token: full }, { reviewToken: full }] }, shown] };
  }
  const visits = await Visit.find(filter).sort({ arrivalAt: -1 }).limit(20).lean<LeanVisit[]>();
  const [patients, tests, doctors] = await Promise.all([
    Patient.find({ _id: { $in: visits.map((v) => v.patientId) } }).lean(),
    TestOrder.find(
      { visitId: { $in: visits.map((v) => v._id) } },
      { visitId: 1, testKey: 1, status: 1, locationCode: 1 },
    )
      .sort({ orderedAt: 1 })
      .lean(),
    Doctor.find(
      { _id: { $in: visits.map((v) => v.preferredDoctorId).filter(Boolean) } },
      { name: 1 },
    ).lean(),
  ]);
  const byId = new Map(patients.map((p) => [p._id.toString(), p]));
  const doctorName = new Map(doctors.map((d) => [d._id.toString(), d.name]));
  return visits.map((v) => ({
    visit: v,
    patient: byId.get(v.patientId.toString()) ?? null,
    tests: tests
      .filter((t) => t.visitId.equals(v._id))
      .map((t) => ({ testKey: t.testKey, status: t.status, locationCode: t.locationCode })),
    preferredDoctorName: v.preferredDoctorId
      ? (doctorName.get(v.preferredDoctorId.toString()) ?? null)
      : null,
  }));
}
