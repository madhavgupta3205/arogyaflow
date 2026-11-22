import { Router } from 'express';
import { requirePermission } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import { getCaseHistory } from '../services/summary/index.js';
import { idParam } from './helpers.js';

// §17 (§8A.12) case history, DOCTOR only (§8A.2). Prompt 12 builds the GET with the
// structured facts; POST (generate) and POST /feedback come with the Phase 2 AI layer.
export const summaryRouter = Router();

summaryRouter.get('/visits/:id/summary', ...requirePermission('caseSummary'), async (req, res) => {
  res.json(await getCaseHistory(idParam(req), now()));
});
