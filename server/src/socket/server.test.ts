import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Types } from 'mongoose';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuthUser } from '../auth/jwt.js';
import {
  app,
  post,
  registerViaApi,
  setupApiHospital,
  useApiClock,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';
import { attachSocketServer, canJoinRoom } from './server.js';

describe('canJoinRoom (§15 rooms)', () => {
  const doctorId = new Types.ObjectId().toString();
  const staff: AuthUser = { id: 'u1', role: 'STAFF' };
  const tech: AuthUser = { id: 'u2', role: 'TECHNICIAN' };
  const doctor: AuthUser = { id: 'u3', role: 'DOCTOR', doctorId };

  it.each([
    ['dept:M', null, true],
    ['dept:N', staff, true],
    ['dept:X', staff, false],
    ['visit:AbC_12-xyZ', null, true],
    ['visit:short', null, false],
    ['staff', null, false],
    ['staff', doctor, false],
    ['staff', staff, true],
    ['diagnostics', staff, false],
    ['diagnostics', tech, true],
    [`doctor:${doctorId}`, null, false],
    [`doctor:${doctorId}`, staff, false],
    [`doctor:${doctorId}`, doctor, true],
    [`doctor:${new Types.ObjectId().toString()}`, doctor, false],
    ['anything', staff, false],
  ] as const)('%s as %j → %s', (room, user, ok) => {
    expect(canJoinRoom(room, user)).toBe(ok);
  });
});

describe('Socket.IO server', () => {
  useMemoryMongo();
  useApiClock();

  let h: ApiHospital;
  let http: HttpServer;
  let detach: () => void;
  let url: string;
  const clients: Socket[] = [];

  beforeEach(async () => {
    h = await setupApiHospital();
    http = createServer(app);
    ({ detach } = attachSocketServer(http));
    await new Promise<void>((r) => http.listen(0, r));
    url = `http://localhost:${(http.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    for (const c of clients.splice(0)) c.disconnect();
    detach(); // restores the previous sink and closes the server
  });

  async function client(rooms: string[], token?: string) {
    const c = connect(url, { transports: ['websocket'], auth: token ? { token } : {} });
    clients.push(c);
    const ack = await c.emitWithAck('join', rooms);
    return { c, ack: ack as { joined: string[]; rejected: string[] } };
  }

  function next<T>(c: Socket, event: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no ${event}`)), 3000);
      c.once(event, (p: T) => {
        clearTimeout(t);
        resolve(p);
      });
    });
  }

  it('a call emits visit:called to the dept room (TV) and the visit room (patient)', async () => {
    const reg = await registerViaApi(h.tokens.staff);
    const { publicId } = reg.body.visit;
    const tv = await client(['dept:M']);
    const patient = await client([`visit:${publicId}`]);
    const otherDept = await client(['dept:N']);
    expect(tv.ack).toEqual({ joined: ['dept:M'], rejected: [] });

    let leaked = false;
    otherDept.c.on('visit:called', () => (leaked = true));
    const onTv = next(tv.c, 'visit:called');
    const onPatient = next(patient.c, 'visit:called');
    const onPatientChanged = next(patient.c, 'visit:changed');
    expect((await post('/queues/next', h.tokens.m1)).status).toBe(200);

    const expected = {
      token: 'M-001',
      roomCode: '101',
      roomName: 'Room 101',
      dept: 'M',
      lane: 'NEW',
    };
    expect(await onTv).toEqual(expected);
    expect(await onPatient).toEqual(expected);
    expect(await onPatientChanged).toEqual({ publicId, status: 'CALLED' });
    expect(leaked).toBe(false);
  });

  it('staff receive queue:changed; private rooms need the right token', async () => {
    const anon = await client(['staff', 'diagnostics', `doctor:${h.m1.doctorId.toString()}`]);
    expect(anon.ack.joined).toEqual([]);
    const doc = await client(
      [`doctor:${h.m1.doctorId.toString()}`, `doctor:${h.m2.doctorId.toString()}`],
      h.tokens.m1,
    );
    expect(doc.ack).toEqual({
      joined: [`doctor:${h.m1.doctorId.toString()}`],
      rejected: [`doctor:${h.m2.doctorId.toString()}`],
    });
    const staff = await client(['staff'], h.tokens.staff);
    expect(staff.ack.joined).toEqual(['staff']);
    const onQueue = next(staff.c, 'queue:changed');
    await registerViaApi(h.tokens.staff);
    expect(await onQueue).toEqual({ dept: 'M' });
  });
});
