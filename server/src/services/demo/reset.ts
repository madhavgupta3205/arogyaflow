// PRD §19.2 Reset: deletes every `isSimulated` record (visits, patients, test orders,
// audit entries, case summaries) and their upload folders (result files and the fused
// image), frees doctors left BUSY with no patient and resets today's counters.
// Seeded and real data are never touched.
import { rm } from 'node:fs/promises';
import type { Types } from 'mongoose';
import path from 'node:path';
import { istDate } from '../../lib/date.js';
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

/**
 * Highest token sequence each of today's counters has among the visits still stored:
 * NEW tokens of visits dated today, review tokens issued today (`reviewDate`).
 * Optionally just one (dept, lane).
 */
async function realTokenMaxima(
  today: string,
  dept?: DeptCode,
  lane?: Lane,
): Promise<Map<string, number>> {
  const deptFilter = dept ? { deptCode: dept } : {};
  const [news, reviews] = await Promise.all([
    lane === 'REVIEW'
      ? []
      : Visit.find(
          { date: today, token: { $exists: true }, ...deptFilter },
          { deptCode: 1, token: 1 },
        ).lean(),
    lane === 'NEW'
      ? []
      : Visit.find(
          { reviewDate: today, reviewToken: { $exists: true }, ...deptFilter },
          { deptCode: 1, reviewToken: 1 },
        ).lean(),
  ]);
  return counterTargets(today, [
    ...news.map((v) => ({ deptCode: v.deptCode, lane: 'NEW' as const, token: v.token ?? null })),
    ...reviews.map((v) => ({
      deptCode: v.deptCode,
      lane: 'REVIEW' as const,
      token: v.reviewToken ?? null,
    })),
  ]);
}

export async function resetSimulated(now: Date): Promise<ResetResult> {
  const today = istDate(now);
  const sim = { isSimulated: true };
  const visitIds = (await Visit.distinct('_id', sim)) as Types.ObjectId[];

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

  // After the delete: every doctor left BUSY with no CALLED/IN_CONSULT visit is freed, so
  // a doctor who called a simulated patient while Reset was running is not left BUSY.
  const engaged = await Visit.distinct('doctorId', {
    status: { $in: ['CALLED', 'IN_CONSULT'] },
    doctorId: { $exists: true },
  });
  const freed = await Roster.updateMany(
    { date: today, status: 'BUSY', doctorId: { $nin: engaged } },
    { $set: { status: 'AVAILABLE' } },
  );
  await Roster.updateMany({ date: today }, { $set: { newSinceReview: 0 } });

  const targets = await realTokenMaxima(today);
  const counters: Record<string, number | null> = {};
  for (const dept of DEPT_CODES) {
    for (const lane of ['NEW', 'REVIEW'] as const) {
      const id = `${today}:${dept}:${lane}`;
      const seq = targets.get(id);
      if (seq) await Counter.updateOne({ _id: id }, { $set: { seq } }, { upsert: true });
      else await Counter.deleteOne({ _id: id });
      // A real registration may have stored a token between the read and the $set:
      // re-read and only ever raise the counter. One still in flight past this re-read
      // hits the unique token index and retries on the next value (`withFreshToken`).
      const again = (await realTokenMaxima(today, dept, lane)).get(id) ?? 0;
      const after = again
        ? await Counter.findOneAndUpdate(
            { _id: id },
            { $max: { seq: again } },
            { upsert: true, returnDocument: 'after' },
          ).lean()
        : await Counter.findById(id).lean();
      counters[id] = after?.seq ?? null;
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
