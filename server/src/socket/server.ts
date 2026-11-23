import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { verifyToken, type AuthUser } from '../auth/jwt.js';
import { DEPT_CODES } from '../models/enums.js';
import { now } from '../lib/clock.js';
import { setEventSink, type EventSink } from './events.js';
import { presence } from './presence.js';

// PRD §15 rooms. Clients join after connecting:
//   socket.emit('join', ['dept:M', 'visit:abc'], ({ joined, rejected }) => …)
// The JWT (if any) goes in the handshake: io({ auth: { token } }).

const DEPT_ROOM = new RegExp(`^dept:(${DEPT_CODES.join('|')})$`);
const VISIT_ROOM = /^visit:[A-Za-z0-9_-]{10}$/; // §12.2 nanoid(10)
const DOCTOR_ROOM = /^doctor:([a-f0-9]{24})$/;

/**
 * Who may join which room (pure). `dept:*` and `visit:*` are public: the TV and the
 * patient page have no login, and their events carry only tokens/rooms/status.
 * `staff`, `diagnostics` and `doctor:{id}` need the matching role (and doctor).
 */
export function canJoinRoom(room: string, user: AuthUser | null): boolean {
  if (DEPT_ROOM.test(room) || VISIT_ROOM.test(room)) return true;
  if (room === 'staff') return user?.role === 'STAFF';
  if (room === 'diagnostics') return user?.role === 'TECHNICIAN';
  const m = DOCTOR_ROOM.exec(room);
  if (m) return user?.role === 'DOCTOR' && user.doctorId === m[1];
  return false;
}

export const MAX_ROOMS_PER_JOIN = 10;

function userOf(socket: Socket): AuthUser | null {
  const token: unknown = (socket.handshake.auth as Record<string, unknown> | undefined)?.token;
  return typeof token === 'string' ? verifyToken(token) : null;
}

function asRooms(v: unknown): string[] {
  const list = Array.isArray(v) ? v : [v];
  return list.filter((r): r is string => typeof r === 'string').slice(0, MAX_ROOMS_PER_JOIN);
}

/** Creates the Socket.IO server and routes every service event (§15) to its rooms. */
export function attachSocketServer(httpServer: HttpServer): { io: Server; detach: () => void } {
  const io = new Server(httpServer);
  io.on('connection', (socket) => {
    const user = userOf(socket);
    socket.on('join', (rooms: unknown, ack?: unknown) => {
      const joined: string[] = [];
      const rejected: string[] = [];
      for (const room of asRooms(rooms)) {
        if (canJoinRoom(room, user)) {
          void socket.join(room);
          joined.push(room);
          const doctor = DOCTOR_ROOM.exec(room);
          if (doctor) presence.joined(doctor[1]!, socket.id); // §19.2 human-driven doctor
        } else {
          rejected.push(room);
        }
      }
      if (typeof ack === 'function') ack({ joined, rejected });
    });
    socket.on('leave', (rooms: unknown) => {
      for (const room of asRooms(rooms)) {
        void socket.leave(room);
        const doctor = DOCTOR_ROOM.exec(room);
        if (doctor) presence.left(doctor[1]!, socket.id, now());
      }
    });
    socket.on('disconnect', () => presence.socketGone(socket.id, now()));
  });
  const sink: EventSink = (e) => {
    // One emit to the union of rooms: a socket in two of them gets the event once.
    io.to(e.rooms).emit(e.event, e.payload);
  };
  const prev = setEventSink(sink);
  return {
    io,
    detach: () => {
      setEventSink(prev);
      void io.close();
    },
  };
}
