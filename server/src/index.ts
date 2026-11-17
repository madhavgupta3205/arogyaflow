import 'dotenv/config';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { connectDb } from './config/db.js';
import { env } from './config/env.js';
import { getSettings } from './models/Settings.js';
import { ensureTodayRoster } from './seed/roster.js';
import { startHousekeeping } from './services/housekeeping/index.js';
import { attachSocketServer } from './socket/server.js';

await connectDb();
await getSettings(); // create Settings with §18 defaults if missing
const created = await ensureTodayRoster(); // PRD §5.4
if (created > 0) console.log(`Created today's roster (${created} doctors)`);

const app = createApp();
const httpServer = createServer(app);

// PRD §15: rooms + events; services emit through this sink from now on.
attachSocketServer(httpServer);

// PRD §18: every 60 s (T7, T13, reservations, T16); the first tick runs now (E29 catch-up).
startHousekeeping();

httpServer.listen(env.PORT, () => {
  console.log(`AROGYAflow server listening on http://localhost:${env.PORT}`);
});
