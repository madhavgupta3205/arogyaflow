import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission, requireRole } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import { DEPT_CODES } from '../models/enums.js';
import { buildQueueView } from '../services/queue/view.js';
import { callNext } from '../services/visits/call.js';
import { ctxOf, scopeDept } from './helpers.js';

export const queuesRouter = Router();

// §17.4 GET /queues/:dept — STAFF any dept; a DOCTOR only their own (approved).
queuesRouter.get(
  '/queues/:dept',
  authenticate,
  requireRole('STAFF', 'DOCTOR'),
  async (req, res) => {
    const { dept } = z.object({ dept: z.enum(DEPT_CODES) }).parse(req.params);
    const allowed = (await scopeDept(req, dept))!;
    res.json(await buildQueueView(allowed, now()));
  },
);

// §17.4 POST /queues/next — `{ visit }` or `{ empty: true }` (E6).
queuesRouter.post('/queues/next', ...requirePermission('callPatient'), async (req, res) => {
  const r = await callNext(ctxOf(req));
  if (!r.called) {
    res.json({ empty: true, message: r.message });
    return;
  }
  res.json({ visit: r.called, lane: r.lane });
});
