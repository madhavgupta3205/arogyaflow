import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import { DEPT_CODES } from '../models/enums.js';
import { auditQuerySchema, queryAudit } from '../services/audit/index.js';
import { getTodayStats } from '../services/stats/index.js';
import { scopeDept } from './helpers.js';

// §17.10 — STAFF all depts; DOCTOR read-only, own dept ('ownDept' scope, §4.2).
export const statsRouter = Router();

statsRouter.get('/audit', ...requirePermission('viewStatsAudit'), async (req, res) => {
  const q = auditQuerySchema.parse(req.query);
  const dept = await scopeDept(req, q.dept);
  res.json(await queryAudit({ ...q, ...(dept ? { dept } : {}) }));
});

// §20.2 fairness statistics for today; overall (+ byDept) without `dept`.
statsRouter.get('/stats/today', ...requirePermission('viewStatsAudit'), async (req, res) => {
  const { dept } = z.object({ dept: z.enum(DEPT_CODES).optional() }).parse(req.query);
  const scoped = await scopeDept(req, dept);
  res.json(await getTodayStats(now(), scoped));
});
