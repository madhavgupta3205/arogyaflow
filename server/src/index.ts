import 'dotenv/config';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 4000);

const app = createApp();
const httpServer = createServer(app);

// Socket.IO server; events from PRD §15 are added with each feature.
export const io = new Server(httpServer);

httpServer.listen(port, () => {
  console.log(`AROGYAflow server listening on http://localhost:${port}`);
});
