import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import { createApp } from '../app.js';
import { signToken } from '../auth/jwt.js';
import { setClock } from '../lib/clock.js';
import { Department } from '../models/Department.js';
import { Room } from '../models/Room.js';
import { User } from '../models/User.js';
import type { Band, DeptCode } from '../models/enums.js';
import { DEPARTMENTS } from '../seed/data/departments.js';
import { getUploadsDir, setUploadsDir } from '../services/tests/files.js';
import { DATE, at, setupHospital, type Hospital } from './visitFixtures.js';

export { DATE, NEXT_DATE, at, plusMin, useRecordedEvents } from './visitFixtures.js';

export const app = createApp();

/** Pinned clock for routes (lib/clock): starts at 10:00 IST on DATE each test. */
export function useApiClock(start: Date = at('10:00')) {
  const clock = { now: start };
  let restore: () => void = () => {};
  beforeEach(() => {
    clock.now = start;
    restore = setClock(() => clock.now);
  });
  afterEach(() => restore());
  return {
    set: (d: Date) => {
      clock.now = d;
    },
    get: () => clock.now,
  };
}

/** A fresh temp uploads dir for the test file. */
export function useTempUploads(): () => string {
  let prev = '';
  let dir = '';
  beforeAll(async () => {
    prev = getUploadsDir();
    dir = await mkdtemp(path.join(tmpdir(), 'arogya-uploads-'));
    setUploadsDir(dir);
  });
  afterAll(async () => {
    setUploadsDir(prev);
    await rm(dir, { recursive: true, force: true });
  });
  return () => dir;
}

export interface ApiHospital extends Hospital {
  tokens: { staff: string; tech: string; m1: string; m2: string; n1: string };
  staffUserId: Types.ObjectId;
}

/** visitFixtures hospital + depts, diagnostics rooms, users and JWTs. */
export async function setupApiHospital(date: string = DATE): Promise<ApiHospital> {
  const h = await setupHospital(date);
  await Department.insertMany(DEPARTMENTS);
  await Room.insertMany(
    [
      ['L-1', 'LAB', 'Sample Collection Lab'],
      ['R-1', 'RADIOLOGY', 'Radiology – X-ray'],
      ['R-2', 'RADIOLOGY', 'Radiology – CT/MRI'],
      ['R-3', 'RADIOLOGY', 'Radiology – PET'],
    ].map(([code, type, name]) => ({ code, type, name, nameHi: name, floor: 'Ground' })),
  );
  const staffUserId = new Types.ObjectId();
  const techUserId = new Types.ObjectId();
  await User.insertMany([
    { _id: staffUserId, email: 's@t.demo', passwordHash: 'x', role: 'STAFF', name: 'Staff' },
    { _id: techUserId, email: 't@t.demo', passwordHash: 'x', role: 'TECHNICIAN', name: 'Tech' },
    ...(['m1', 'm2', 'n1', 'o1'] as const).map((k) => ({
      _id: h[k].userId,
      email: `${k}@t.demo`,
      passwordHash: 'x',
      role: 'DOCTOR',
      name: `Dr. ${k.toUpperCase()}`,
      doctorId: h[k].doctorId,
    })),
  ]);
  const doc = (k: 'm1' | 'm2' | 'n1') =>
    signToken({ id: h[k].userId.toString(), role: 'DOCTOR', doctorId: h[k].doctorId.toString() });
  return {
    ...h,
    staffUserId,
    tokens: {
      staff: signToken({ id: staffUserId.toString(), role: 'STAFF' }),
      tech: signToken({ id: techUserId.toString(), role: 'TECHNICIAN' }),
      m1: doc('m1'),
      m2: doc('m2'),
      n1: doc('n1'),
    },
  };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export function get(path: string, token?: string) {
  const r = request(app).get(`/api${path}`);
  return token ? r.set(auth(token)) : r;
}
export function post(path: string, token: string | undefined, body: object = {}) {
  const r = request(app).post(`/api${path}`);
  return (token ? r.set(auth(token)) : r).send(body);
}
export function patch(path: string, token: string, body: object) {
  return request(app).patch(`/api${path}`).set(auth(token)).send(body);
}

export interface PatientOpts {
  name?: string;
  phone?: string;
  age?: number;
  dept?: DeptCode;
  chips?: string[];
  freeText?: string;
  duration?: string;
  severity?: string;
  finalBand?: Band;
  changeReason?: string;
  redFlagOverrideReason?: string;
  followUp?: boolean;
}

/** Builds the triage input; runs POST /triage/preview; returns the POST /visits body. */
export async function registrationBody(staffToken: string, o: PatientOpts = {}) {
  const age = o.age ?? 40;
  const triageInput = {
    age,
    chips: o.chips ?? ['FEVER'],
    ...(o.freeText ? { freeText: o.freeText } : {}),
    duration: o.duration ?? '1–3 days',
    severity: o.severity ?? 'Moderate',
  };
  const preview = await post('/triage/preview', staffToken, triageInput);
  if (preview.status !== 200) throw new Error(`preview failed: ${JSON.stringify(preview.body)}`);
  // Like the Staff Desk: the token travels next to the result, not inside it.
  const triageResult = { ...preview.body } as { suggestedBand: Band } & Record<string, unknown>;
  const previewToken = triageResult.previewToken as string;
  delete triageResult.previewToken;
  delete triageResult.previewExpiresAt;
  return {
    patient: { name: o.name ?? 'Ramesh Kumar', age, gender: 'M', phone: o.phone ?? '9811100001' },
    deptCode: o.dept ?? 'M',
    followUp: o.followUp ?? false,
    triageInput,
    triageResult,
    finalBand: o.finalBand ?? triageResult.suggestedBand,
    previewToken,
    ...(o.changeReason ? { changeReason: o.changeReason } : {}),
    ...(o.redFlagOverrideReason ? { redFlagOverrideReason: o.redFlagOverrideReason } : {}),
  };
}

/** preview + POST /visits; returns the supertest response. */
export async function registerViaApi(staffToken: string, o: PatientOpts = {}) {
  return post('/visits', staffToken, await registrationBody(staffToken, o));
}

// Smallest valid file headers for the §9.5 magic-byte checks.
export const PDF = Buffer.from('%PDF-1.4\n%fake result\n');
export const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake png'),
]);
export const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake jpg')]);

/** PNG signature + IHDR declaring width × height (what a decoder reads first). */
export function pngDeclaring(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'latin1');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr.set([8, 0, 0, 0, 0], 16);
  return Buffer.concat([PNG.subarray(0, 8), ihdr, Buffer.from('rest of a png')]);
}

/** SOI + APP0 + SOF0 declaring width × height. */
export function jpegDeclaring(width: number, height: number): Buffer {
  const app0 = Buffer.from([
    0xff,
    0xe0,
    0x00,
    0x10,
    ...Buffer.from('JFIF\0'),
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
  ]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}
