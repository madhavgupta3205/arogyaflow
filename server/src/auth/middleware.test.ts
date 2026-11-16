import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorHandler } from '../lib/errors.js';
import type { Role } from '../models/enums.js';
import { signToken } from './jwt.js';
import { authenticate, requirePermission, requireRole } from './middleware.js';

function testApp() {
  const app = express();
  const ok: express.RequestHandler = (req, res) => {
    res.json({ scope: req.permissionScope ?? null, role: req.user?.role ?? null });
  };
  app.get('/call-next', ...requirePermission('callPatient'), ok);
  app.get('/roster', ...requirePermission('editRoster'), ok);
  app.get('/stats', ...requirePermission('viewStatsAudit'), ok);
  app.get('/worklist', ...requirePermission('diagnostics'), ok);
  app.get('/tv', ...requirePermission('viewTvBoard'), ok);
  app.get('/staff-only', authenticate, requireRole('STAFF'), ok);
  app.use(errorHandler);
  return app;
}

const app = testApp();
const tokenFor = (role: Role) => `Bearer ${signToken({ id: '64b000000000000000000001', role })}`;

describe('requirePermission', () => {
  it.each([
    ['DOCTOR', 200],
    ['STAFF', 403],
    ['TECHNICIAN', 403],
  ] as const)('call next: %s → %i', async (role, status) => {
    const res = await request(app).get('/call-next').set('Authorization', tokenFor(role));
    expect(res.status).toBe(status);
    if (status === 403)
      expect(res.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });
  });

  it('anonymous → 401 with error shape', async () => {
    const res = await request(app).get('/call-next');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('garbage / wrongly signed token → 401', async () => {
    expect((await request(app).get('/call-next').set('Authorization', 'Bearer nope')).status).toBe(
      401,
    );
    expect(
      (
        await request(app)
          .get('/call-next')
          .set('Authorization', tokenFor('DOCTOR').slice(0, -3) + 'abc')
      ).status,
    ).toBe(401);
  });

  it('passes the narrower scope on: DOCTOR editRoster → ownStatus, STAFF → all', async () => {
    const d = await request(app).get('/roster').set('Authorization', tokenFor('DOCTOR'));
    expect(d.body.scope).toBe('ownStatus');
    const s = await request(app).get('/roster').set('Authorization', tokenFor('STAFF'));
    expect(s.body.scope).toBe('all');
    expect(
      (await request(app).get('/roster').set('Authorization', tokenFor('TECHNICIAN'))).status,
    ).toBe(403);
  });

  it('stats/audit: DOCTOR read-only own dept, TECHNICIAN forbidden', async () => {
    expect(
      (await request(app).get('/stats').set('Authorization', tokenFor('DOCTOR'))).body.scope,
    ).toBe('ownDept');
    expect(
      (await request(app).get('/stats').set('Authorization', tokenFor('TECHNICIAN'))).status,
    ).toBe(403);
  });

  it('worklists: TECHNICIAN only', async () => {
    expect(
      (await request(app).get('/worklist').set('Authorization', tokenFor('TECHNICIAN'))).status,
    ).toBe(200);
    expect(
      (await request(app).get('/worklist').set('Authorization', tokenFor('DOCTOR'))).status,
    ).toBe(403);
  });

  it('public action needs no token', async () => {
    const res = await request(app).get('/tv');
    expect(res.status).toBe(200);
    expect(res.body.scope).toBe('all');
  });
});

describe('requireRole', () => {
  it('allows listed role, forbids others', async () => {
    expect(
      (await request(app).get('/staff-only').set('Authorization', tokenFor('STAFF'))).status,
    ).toBe(200);
    expect(
      (await request(app).get('/staff-only').set('Authorization', tokenFor('DOCTOR'))).status,
    ).toBe(403);
  });
});
