import { z } from 'zod';
import { TEST_CATEGORIES } from '../../models/enums.js';
import { istDate, istDateTime } from '../../lib/date.js';
import { Patient } from '../../models/Patient.js';
import { TestOrder } from '../../models/TestOrder.js';
import { User } from '../../models/User.js';
import { Visit } from '../../models/Visit.js';
import { TEST_CATALOGUE } from '../../seed/data/testCatalogue.js';
import type { LeanVisit } from '../queue/queries.js';

export const completedTodayQuerySchema = z.object({
  category: z.enum(TEST_CATEGORIES).optional(),
});

export const COMPLETED_TODAY_LIMIT = 50;

/**
 * §17 addition (Prompt 8) GET /tests/completed-today — the §11.4 "Recently completed"
 * list: orders COMPLETED since 00:00 IST today, newest first (capped).
 */
export async function loadCompletedToday(q: z.infer<typeof completedTodayQuerySchema>, now: Date) {
  const since = istDateTime(istDate(now), '00:00');
  const orders = await TestOrder.find({
    status: 'COMPLETED',
    completedAt: { $gte: since, $lte: now },
    ...(q.category ? { category: q.category } : {}),
  })
    .sort({ completedAt: -1 })
    .limit(COMPLETED_TODAY_LIMIT)
    .lean();
  const visits = await Visit.find({ _id: { $in: orders.map((o) => o.visitId) } }).lean<
    LeanVisit[]
  >();
  const vById = new Map(visits.map((v) => [v._id.toString(), v]));
  const [patients, users] = await Promise.all([
    Patient.find({ _id: { $in: visits.map((v) => v.patientId) } }, { name: 1, age: 1 }).lean(),
    User.find(
      { _id: { $in: orders.flatMap((o) => (o.completedBy ? [o.completedBy] : [])) } },
      {
        name: 1,
      },
    ).lean(),
  ]);
  const pById = new Map(patients.map((p) => [p._id.toString(), p]));
  const uById = new Map(users.map((u) => [u._id.toString(), u]));
  return orders.flatMap((o) => {
    const v = vById.get(o.visitId.toString());
    if (!v) return [];
    const p = pById.get(v.patientId.toString());
    const cat = TEST_CATALOGUE[o.testKey as keyof typeof TEST_CATALOGUE];
    return [
      {
        orderId: o._id.toString(),
        visitId: v._id.toString(),
        token: o.token,
        patient: p ? { name: p.name, age: p.age } : null,
        testKey: o.testKey,
        testName: cat?.name ?? o.testKey,
        category: o.category,
        completedAt: o.completedAt,
        completedBy: o.completedBy ? (uById.get(o.completedBy.toString())?.name ?? null) : null,
        fileCount: o.files.length,
        resultNote: o.resultNote ?? null,
        // §17 addition (Prompt 10): the visit's §10.4 status, for the §11.4 fusion chip.
        fusionStatus: v.fusionStatus,
      },
    ];
  });
}
