import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashPassword } from '../auth/password.js';
import { Doctor } from '../models/Doctor.js';
import { User } from '../models/User.js';
import { useMemoryMongo } from '../test/memoryMongo.js';

useMemoryMongo();
const app = createApp();

beforeEach(async () => {
  const passwordHash = await hashPassword('demo1234');
  const doctor = await Doctor.create({ name: 'Dr. Neha Mehta', deptCode: 'N' });
  await User.create([
    { email: 'staff1@arogya.demo', passwordHash, role: 'STAFF', name: 'Registration Staff 1' },
    {
      email: 'neha@arogya.demo',
      passwordHash,
      role: 'DOCTOR',
      name: 'Dr. Neha Mehta',
      doctorId: doctor._id,
    },
  ]);
});

describe('POST /api/auth/login', () => {
  it('returns token + user without passwordHash', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'staff1@arogya.demo', password: 'demo1234' });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toEqual({
      id: expect.any(String),
      email: 'staff1@arogya.demo',
      role: 'STAFF',
      name: 'Registration Staff 1',
    });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('token expires in 8 h (§11.1) and carries role + doctorId', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'neha@arogya.demo', password: 'demo1234' });
    const payload = jwt.decode(res.body.token) as {
      exp: number;
      iat: number;
      role: string;
      doctorId: string;
    };
    expect(payload.exp - payload.iat).toBe(8 * 3600);
    expect(payload.role).toBe('DOCTOR');
    expect(payload.doctorId).toBe(res.body.user.doctorId);
  });

  it('email is case-insensitive', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: ' Staff1@Arogya.Demo ', password: 'demo1234' });
    expect(res.status).toBe(200);
  });

  it.each([
    ['wrong password', { email: 'staff1@arogya.demo', password: 'nope' }],
    ['unknown email', { email: 'ghost@arogya.demo', password: 'demo1234' }],
  ])('%s → 401 with the same message', async (_label, body) => {
    const res = await request(app).post('/api/auth/login').send(body);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
    });
  });

  it.each([
    ['missing password', { email: 'staff1@arogya.demo' }],
    ['bad email', { email: 'not-an-email', password: 'x' }],
    ['empty body', {}],
  ])('%s → 400 VALIDATION_ERROR', async (_label, body) => {
    const res = await request(app).post('/api/auth/login').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/auth/me', () => {
  it('returns the user for a valid token', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'neha@arogya.demo', password: 'demo1234' });
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual(login.body.user);
    expect(res.body.user.doctorId).toEqual(expect.any(String));
  });

  it('401 without token', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  it('401 with garbage token', async () => {
    expect(
      (await request(app).get('/api/auth/me').set('Authorization', 'Bearer abc.def.ghi')).status,
    ).toBe(401);
  });
});
