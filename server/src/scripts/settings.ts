// `npm run settings -w server -- opdCloseTime=23:59 registrationCloseTime=23:00`
// Edits the Settings document (§18) of the local database. With no arguments it prints
// the current values. `key=default` restores a §18 default. Used for after-hours demos
// and rehearsals (README "Demo day"): after opdCloseTime, housekeeping T16 closes every
// waiting patient within a minute. The running server reads Settings on each request,
// so no restart is needed. `npm run seed` also restores every default.
import 'dotenv/config';
import { connectDb, disconnectDb } from '../config/db.js';
import { Settings, getSettings } from '../models/Settings.js';
import { parseSettingArgs } from './settingsArgs.js';

const args = process.argv.slice(2);
let changes: ReturnType<typeof parseSettingArgs>;
try {
  changes = parseSettingArgs(args);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
await connectDb();
await getSettings();
if (Object.keys(changes).length > 0) {
  await Settings.updateOne({ _id: 'global' }, { $set: changes });
}
const s = await getSettings();
const show = ['opdOpenTime', 'opdCloseTime', 'registrationCloseTime', ...Object.keys(changes)];
console.table(
  Object.fromEntries([...new Set(show)].map((k) => [k, (s as Record<string, unknown>)[k]])),
);
await disconnectDb();
