import 'dotenv/config';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app.js';
import { connectDb } from './config/db.js';
import { env } from './config/env.js';
import { getSettings } from './models/Settings.js';
import { ensureTodayRoster } from './seed/roster.js';

await connectDb();
await getSettings(); // create Settings with §18 defaults if missing
const created = await ensureTodayRoster(); // PRD §5.4
if (created > 0) console.log(`Created today's roster (${created} doctors)`);

const app = createApp();
const httpServer = createServer(app);

// Socket.IO server; events from PRD §15 are added with each feature.
export const io = new Server(httpServer);

httpServer.listen(env.PORT, () => {
  console.log(`AROGYAflow server listening on http://localhost:${env.PORT}`);
});
