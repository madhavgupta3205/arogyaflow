// PRD §19.2 Reset: deletes every `isSimulated` record (visits, patients, test orders,
// audit entries, case summaries) and their upload folders (result files and the fused
// image), frees doctors busy with a simulated patient and resets today's counters.
// Seeded and real data are never touched.
import { rm } from 'node:fs/promises';
import type { Types } from 'mongoose';
import path from 'node:path';
import { istDate, istDateTime } from '../../lib/date.js';
import { AuditLog } from '../../models/AuditLog.js';
import { CaseSummary } from '../../models/CaseSummary.js';
import { Counter } from '../../models/Counter.js';
import { DEPT_CODES, type DeptCode, type Lane } from '../../models/enums.js';
import { Patient } from '../../models/Patient.js';
import { Roster } from '../../models/Roster.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { emitEvent, queueChanged, rosterChanged } from '../../socket/events.js';
import { getUploadsDir } from '../tests/files.js';

export interface ResetResult {
  visits: number;
  patients: number;
  testOrders: number;
  auditEntries: number;
  caseSummaries: number;
  uploadFolders: number;
  doctorsFreed: number;
  counters: Record<string, number | null>;
}

/** The sequence number in a token ("M-031" → 31, "NR-002" → 2). */
export function tokenSeq(token: string | null | undefined): number {
  const m = /-(\d+)$/.exec(token ?? '');
  return m ? Number(m[1]) : 0;
}

/**
 * Today's token counters after Reset (approved Q5): each goes back to the highest
 * sequence a real visit still holds today, or is removed if there is none, so the next
 * real patient never gets a token already printed on a slip.
 */
export function counterTargets(
  today: string,
  real: { deptCode: DeptCode; lane: Lane; token: string | null }[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const v of real) {
    const id = `${today}:${v.deptCode}:${v.lane}`;
    out.set(id, Math.max(out.get(id) ?? 0, tokenSeq(v.token)));
  }
  return out;
}

export async function resetSimulated(now: Date): Promise<ResetResult> {
  const today = istDate(now);
  const dayStart = istDateTime(today, '00:00');
  const sim = { isSimulated: true };
  const [visitIds, busy] = await Promise.all([
    Visit.distinct('_id', sim) as Promise<Types.ObjectId[]>,
    Visit.find(
      { ...sim, status: { $in: ['CALLED', 'IN_CONSULT'] }, doctorId: { $exists: true } },
      { doctorId: 1 },
    ).lean(),
  ]);

  const [visits, patients, testOrders, auditEntries, caseSummaries] = await Promise.all([
    Visit.deleteMany(sim),
    Patient.deleteMany(sim),
    TestOrder.deleteMany(sim),
    AuditLog.deleteMany(sim),
    CaseSummary.deleteMany(sim),
  ]);

  const uploads = getUploadsDir();
  await Promise.all(
    visitIds.map((id) => rm(path.join(uploads, id.toString()), { recursive: true, force: true })),
  );

  const freed = await Roster.updateMany(
    {
      date: today,
      doctorId: { $in: busy.flatMap((b) => (b.doctorId ? [b.doctorId] : [])) },
      status: 'BUSY',
    },
    { $set: { status: 'AVAILABLE' } },
  );
  await Roster.updateMany({ date: today }, { $set: { newSinceReview: 0 } });

  // Tokens still held today by real visits: NEW tokens of visits dated today, review
  // tokens of reviews checked in today (their arrivalAt is the check-in time).
  const [news, reviews] = await Promise.all([
    Visit.find({ date: today, token: { $exists: true } }, { deptCode: 1, token: 1 }).lean(),
    Visit.find(
      { reviewToken: { $exists: true }, lane: 'REVIEW', arrivalAt: { $gte: dayStart } },
      { deptCode: 1, reviewToken: 1 },
    ).lean(),
  ]);
  const targets = counterTargets(today, [
    ...news.map((v) => ({ deptCode: v.deptCode, lane: 'NEW' as const, token: v.token ?? null })),
    ...reviews.map((v) => ({
      deptCode: v.deptCode,
      lane: 'REVIEW' as const,
      token: v.reviewToken ?? null,
    })),
  ]);
  const counters: Record<string, number | null> = {};
  for (const dept of DEPT_CODES) {
    for (const lane of ['NEW', 'REVIEW'] as const) {
      const id = `${today}:${dept}:${lane}`;
      const seq = targets.get(id);
      if (seq) {
        await Counter.updateOne({ _id: id }, { $set: { seq } }, { upsert: true });
        counters[id] = seq;
      } else {
        await Counter.deleteOne({ _id: id });
        counters[id] = null;
      }
    }
    emitEvent(queueChanged(dept));
    emitEvent(rosterChanged(dept));
  }

  return {
    visits: visits.deletedCount,
    patients: patients.deletedCount,
    testOrders: testOrders.deletedCount,
    auditEntries: auditEntries.deletedCount,
    caseSummaries: caseSummaries.deletedCount,
    uploadFolders: visitIds.length,
    doctorsFreed: freed.modifiedCount,
    counters,
  };
}
