// `npm run db:counts -w server`: one JSON line with document counts, all and simulated
// (§19.3). Used by the demo e2e and the live demo session to show that Reset leaves the
// seeded and real data exactly as it was.
import 'dotenv/config';
import { connectDb, disconnectDb } from '../config/db.js';
import { AuditLog } from '../models/AuditLog.js';
import { CaseSummary } from '../models/CaseSummary.js';
import { Counter } from '../models/Counter.js';
import { istDate } from '../lib/date.js';
import { Patient } from '../models/Patient.js';
import { TestOrder } from '../models/TestOrder.js';
import { Visit } from '../models/Visit.js';

await connectDb();
const models = {
  visits: Visit,
  patients: Patient,
  testOrders: TestOrder,
  auditLog: AuditLog,
  caseSummaries: CaseSummary,
};
const out: Record<string, { all: number; simulated: number }> = {};
for (const [k, m] of Object.entries(models)) {
  const model = m as typeof Visit;
  out[k] = {
    all: await model.countDocuments(),
    simulated: await model.countDocuments({ isSimulated: true }),
  };
}
// Today's token counters (Reset puts them back to the highest real token, or removes them).
const counters = Object.fromEntries(
  (await Counter.find({ _id: { $regex: `^${istDate(new Date())}:` } }).lean()).map((c) => [
    c._id,
    c.seq,
  ]),
);
console.log(JSON.stringify({ ...out, counters }));
await disconnectDb();
