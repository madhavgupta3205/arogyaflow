import { z } from 'zod';
import { addDays, istDate } from '../../lib/date.js';
import { GENDERS } from '../../models/enums.js';
import { Patient } from '../../models/Patient.js';
import { getSettings } from '../../models/Settings.js';
import { Visit } from '../../models/Visit.js';
import type { LeanVisit } from '../queue/queries.js';

export const phoneSchema = z
  .string()
  .transform((s) => s.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^\d{10}$/, 'Phone must be 10 digits'));

/** §17.3 `patient` body. */
export const patientBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  age: z.number().int().min(0).max(120),
  gender: z.enum(GENDERS),
  phone: phoneSchema,
});
export type PatientBody = z.infer<typeof patientBodySchema>;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Real and simulated (§19.3) patients never match each other. */
function simFilter(isSimulated: boolean) {
  return isSimulated ? { isSimulated: true } : { isSimulated: { $ne: true } };
}

/**
 * Registration has no patientId (§17.3): the same phone + name (trimmed,
 * case-insensitive) is the same patient; age and gender are refreshed. Otherwise a
 * new Patient is created (families may share a phone). Demo mode passes
 * `isSimulated`, so a random demo phone never attaches to a real patient.
 */
export async function findOrCreatePatient(p: PatientBody, opts: { isSimulated?: boolean } = {}) {
  const isSimulated = opts.isSimulated ?? false;
  const existing = await Patient.findOneAndUpdate(
    {
      phone: p.phone,
      name: { $regex: `^${escapeRegex(p.name)}$`, $options: 'i' },
      ...simFilter(isSimulated),
    },
    { $set: { age: p.age, gender: p.gender } },
    { returnDocument: 'after', sort: { createdAt: 1 } },
  ).lean();
  if (existing) return existing;
  return (await Patient.create({ ...p, isSimulated })).toObject();
}

/**
 * §17.3 GET /patients/lookup?phone= : the patient most recently seen on this phone,
 * their visits within `followUpLookbackDays` (§18, drives the Follow-up tick) and
 * their visits still active today. Simulated (demo) patients are left out.
 */
export async function lookupPatient(phone: string, now: Date) {
  const patients = await Patient.find({ phone, ...simFilter(false) }).lean();
  if (patients.length === 0) return { recentVisits: [], activeVisitsToday: [] };
  const today = istDate(now);
  const latest = await Visit.findOne({ patientId: { $in: patients.map((p) => p._id) } })
    .sort({ arrivalAt: -1 })
    .lean<LeanVisit>();
  const patient =
    patients.find((p) => latest && p._id.equals(latest.patientId)) ??
    patients.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0))[0]!;
  const s = await getSettings();
  const [recentVisits, activeVisitsToday] = await Promise.all([
    Visit.find({
      patientId: patient._id,
      date: { $gte: addDays(today, -s.followUpLookbackDays) },
    })
      .sort({ arrivalAt: -1 })
      .limit(20)
      .lean<LeanVisit[]>(),
    Visit.find({ patientId: patient._id, date: today, status: { $ne: 'COMPLETED' } })
      .sort({ arrivalAt: -1 })
      .lean<LeanVisit[]>(),
  ]);
  return { patient, recentVisits, activeVisitsToday };
}
