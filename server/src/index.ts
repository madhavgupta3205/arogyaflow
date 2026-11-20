import 'dotenv/config';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createApp } from './app.js';
import { connectDb } from './config/db.js';
import { env } from './config/env.js';
import { getSettings } from './models/Settings.js';
import { ensureTodayRoster } from './seed/roster.js';
import { failStalePendingFusion, logFusionHealthWhenKnown } from './services/fusion/index.js';
import { startHousekeeping } from './services/housekeeping/index.js';
import { startLlmWarmUp } from './services/triage/llm.js';
import { warmUpKeywords } from './services/triage/keywords.js';
import { attachSocketServer } from './socket/server.js';

await connectDb();
await getSettings(); // create Settings with §18 defaults if missing
const created = await ensureTodayRoster(); // PRD §5.4
if (created > 0) console.log(`Created today's roster (${created} doctors)`);

const app = createApp();
const httpServer = createServer(app);

// PRD §15: rooms + events; services emit through this sink from now on.
attachSocketServer(httpServer);

// PRD §10.4 / E21: a PENDING fusion lost its request when the old process stopped →
// FAILED (shows "Try fusion again"). Then report the fusion service once it answers;
// the server works without it.
const stale = await failStalePendingFusion();
if (stale > 0) console.log(`Fusion: ${stale} interrupted run(s) marked FAILED`);
logFusionHealthWhenKnown();

// PRD §18: every 60 s (T7, T13, reservations, T16); the first tick runs now (E29 catch-up).
startHousekeeping();

// PRD §8.10: compile the keyword regexes now (the first use costs ~0.7 s), and §8.7: load
// the triage model in the background; registration never waits for it.
console.log(`Triage keywords ready (${warmUpKeywords()} ms)`);
startLlmWarmUp();

// Listen on every interface so phones on the same Wi-Fi can reach the demo (the
// client's Vite proxy forwards /api and /socket.io here).
httpServer.listen(env.PORT, '0.0.0.0', () => {
  const lan = lanAddress();
  console.log(
    `AROGYAflow server listening on http://localhost:${env.PORT}` +
      (lan ? ` and http://${lan}:${env.PORT}` : ''),
  );
});

/** First non-internal IPv4 address (en0 first), or null when offline. */
function lanAddress(): string | null {
  const all = networkInterfaces();
  const names = Object.keys(all).sort((a, b) => (a === 'en0' ? -1 : b === 'en0' ? 1 : 0));
  for (const name of names) {
    for (const i of all[name] ?? []) {
      if (i.family === 'IPv4' && !i.internal) return i.address;
    }
  }
  return null;
}
