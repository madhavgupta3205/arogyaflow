import { z } from 'zod';
import type { Band } from '../../models/enums.js';
import { TEST_CATEGORIES } from '../../models/enums.js';
import { Patient } from '../../models/Patient.js';
import { TestOrder } from '../../models/TestOrder.js';
import { User } from '../../models/User.js';
import { Visit } from '../../models/Visit.js';
import { TEST_CATALOGUE } from '../../seed/data/testCatalogue.js';
import type { LeanVisit } from '../queue/queries.js';

export const worklistQuerySchema = z.object({
  category: z.enum(TEST_CATEGORIES).optional(),
  testKey: z.string().trim().min(1).optional(),
});

const BAND_ORDER: Record<Band, number> = { URGENT: 0, PRIORITY: 1, ROUTINE: 2 };

/** §9.4 order: visit band URGENT → PRIORITY → ROUTINE, then `orderedAt` oldest first. Pure. */
export function compareWorklist(
  a: { band: Band; orderedAt: Date },
  b: { band: Band; orderedAt: Date },
): number {
  return BAND_ORDER[a.band] - BAND_ORDER[b.band] || a.orderedAt.getTime() - b.orderedAt.getTime();
}

/** §17.7 GET /tests/worklist: open (ORDERED) orders of TESTS_PENDING visits, §9.4 columns. */
export async function loadWorklist(q: z.infer<typeof worklistQuerySchema>, now: Date) {
  const orders = await TestOrder.find({
    status: 'ORDERED',
    ...(q.category ? { category: q.category } : {}),
    ...(q.testKey ? { testKey: q.testKey } : {}),
  }).lean();
  const visits = await Visit.find({
    _id: { $in: orders.map((o) => o.visitId) },
    status: 'TESTS_PENDING',
  }).lean<LeanVisit[]>();
  const vById = new Map(visits.map((v) => [v._id.toString(), v]));
  const [patients, users] = await Promise.all([
    Patient.find({ _id: { $in: visits.map((v) => v.patientId) } }).lean(),
    User.find({ _id: { $in: orders.map((o) => o.orderedBy) } }, { name: 1 }).lean(),
  ]);
  const pById = new Map(patients.map((p) => [p._id.toString(), p]));
  const uById = new Map(users.map((u) => [u._id.toString(), u]));
  return orders
    .flatMap((o) => {
      const v = vById.get(o.visitId.toString());
      if (!v) return [];
      const p = pById.get(v.patientId.toString());
      const cat = TEST_CATALOGUE[o.testKey as keyof typeof TEST_CATALOGUE];
      return [
        {
          orderId: o._id.toString(),
          visitId: v._id.toString(),
          token: v.lane === 'REVIEW' ? (v.reviewToken ?? v.token) : v.token,
          band: v.band,
          patient: p ? { name: p.name, age: p.age, gender: p.gender } : null,
          testKey: o.testKey,
          testName: cat?.name ?? o.testKey,
          category: o.category,
          locationCode: o.locationCode,
          note: o.note ?? null,
          orderedBy: uById.get(o.orderedBy.toString())?.name ?? null,
          orderedAt: o.orderedAt,
          waitingMinutes: Math.max(0, Math.floor((now.getTime() - o.orderedAt.getTime()) / 60_000)),
        },
      ];
    })
    .sort(compareWorklist);
}
