import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { errorHandler } from './errors.js';

describe('errorHandler (§17 error shape)', () => {
  const app = createApp();

  it('a JSON body over the limit → 413 PAYLOAD_TOO_LARGE', async () => {
    const r = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ username: 'x'.repeat(200 * 1024), password: 'y' }));
    expect(r.status).toBe(413);
    expect(r.body).toEqual({ error: { code: 'PAYLOAD_TOO_LARGE', message: expect.any(String) } });
  });

  it('malformed JSON → 400 VALIDATION_ERROR', async () => {
    const r = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"username":');
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('any other error with a 4xx status keeps it, in the §17 shape', async () => {
    const r = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json; charset=klingon')
      .send('{}');
    expect(r.status).toBe(415);
    expect(r.body).toEqual({
      error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: expect.any(String) },
    });
  });

  it('hides messages not marked safe; 5xx and plain errors → 500 INTERNAL', async () => {
    const t = express();
    t.get('/secret-4xx', () => {
      throw Object.assign(new Error('db password is hunter2'), { statusCode: 404 });
    });
    t.get('/exposed-4xx', () => {
      throw Object.assign(new Error('Range not satisfiable here'), { status: 416, expose: true });
    });
    t.get('/5xx', () => {
      throw Object.assign(new Error('upstream'), { status: 503 });
    });
    t.get('/plain', () => {
      throw new Error('boom');
    });
    t.use(errorHandler);

    const secret = await request(t).get('/secret-4xx');
    expect(secret.status).toBe(404);
    expect(secret.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Not Found' } });
    const exposed = await request(t).get('/exposed-4xx');
    expect(exposed.body).toEqual({
      error: { code: 'RANGE_NOT_SATISFIABLE', message: 'Range not satisfiable here' },
    });
    const orig = console.error;
    console.error = () => {};
    try {
      for (const p of ['/5xx', '/plain']) {
        const r = await request(t).get(p);
        expect(r.status).toBe(500);
        expect(r.body).toEqual({ error: { code: 'INTERNAL', message: 'Internal server error' } });
      }
    } finally {
      console.error = orig;
    }
  });
});
