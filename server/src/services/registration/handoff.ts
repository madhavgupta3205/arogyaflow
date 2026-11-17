import { istDate } from '../../lib/date.js';
import { AuditLog } from '../../models/AuditLog.js';
import { Patient } from '../../models/Patient.js';
import { User } from '../../models/User.js';
import { loadEmergencyHandoff } from '../queue/queries.js';

/**
 * §11.2 Emergency handoff panel (§17 addition, Prompt 5b): today's patients sent to
 * E-1 (T2), oldest first, with the staff member who sent them (from the
 * REDIRECT_EMERGENCY audit entry). STAFF only; never on a public route.
 */
export async function listEmergencyHandoff(now: Date) {
  const visits = await loadEmergencyHandoff(istDate(now));
  const ids = visits.map((v) => v._id);
  const [patients, entries] = await Promise.all([
    Patient.find(
      { _id: { $in: visits.map((v) => v.patientId) } },
      { name: 1, age: 1, gender: 1 },
    ).lean(),
    AuditLog.find({ action: 'REDIRECT_EMERGENCY', visitId: { $in: ids } }).lean(),
  ]);
  const users = await User.find(
    { _id: { $in: entries.map((e) => e.actorUserId) } },
    { name: 1 },
  ).lean();
  const patientOf = new Map(patients.map((p) => [p._id.toString(), p]));
  const entryOf = new Map(entries.map((e) => [e.visitId!.toString(), e]));
  const userName = new Map(users.map((u) => [u._id.toString(), u.name]));
  return visits.map((v) => {
    const p = patientOf.get(v.patientId.toString());
    const e = entryOf.get(v._id.toString());
    return {
      visitId: v._id.toString(),
      at: e?.at ?? v.arrivalAt,
      patient: p ? { name: p.name, age: p.age, gender: p.gender } : null,
      deptCode: v.deptCode,
      redFlags: v.triage?.redFlags ?? [],
      staffName: e ? (userName.get(e.actorUserId.toString()) ?? null) : null,
    };
  });
}
