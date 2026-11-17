import { Router } from 'express';
import { authenticate, requirePermission, requireRole } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import { listTodayRoster, rosterPatchSchema, updateRoster } from '../services/roster/index.js';
import { ctxOf, idParam } from './helpers.js';

// §17.6
export const rosterRouter = Router();

rosterRouter.get(
  '/roster/today',
  authenticate,
  requireRole('STAFF', 'DOCTOR'),
  async (_req, res) => {
    res.json({ roster: await listTodayRoster(now()) });
  },
);

// STAFF: any row, room + status. DOCTOR: scope 'ownStatus' — own row, status only.
rosterRouter.patch('/roster/:id', ...requirePermission('editRoster'), async (req, res) => {
  const patch = rosterPatchSchema.parse(req.body);
  const scope = req.permissionScope === 'all' ? 'all' : 'ownStatus';
  res.json({ roster: await updateRoster(ctxOf(req), idParam(req), patch, scope) });
});
