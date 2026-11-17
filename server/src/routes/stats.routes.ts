import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth/middleware.js';
import { HttpError } from '../lib/errors.js';
import { DEPT_CODES } from '../models/enums.js';
import { auditQuerySchema, queryAudit } from '../services/audit/index.js';
import { scopeDept } from './helpers.js';

// §17.10 — STAFF all depts; DOCTOR read-only, own dept ('ownDept' scope, §4.2).
export const statsRouter = Router();

statsRouter.get('/audit', ...requirePermission('viewStatsAudit'), async (req, res) => {
  const q = auditQuerySchema.parse(req.query);
  const dept = await scopeDept(req, q.dept);
  res.json(await queryAudit({ ...q, ...(dept ? { dept } : {}) }));
});

// §20.2 payload is built in Prompt 13; the scope is enforced now.
statsRouter.get('/stats/today', ...requirePermission('viewStatsAudit'), async (req) => {
  const { dept } = z.object({ dept: z.enum(DEPT_CODES).optional() }).parse(req.query);
  await scopeDept(req, dept);
  throw new HttpError(501, 'NOT_IMPLEMENTED', 'Fairness statistics arrive with the Stats page');
});
