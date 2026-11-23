import { Router } from 'express';
import { requirePermission } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import {
  demoConfigSchema,
  demoEngine,
  demoStatus,
  resetSimulated,
} from '../services/demo/index.js';

// §17.10 demo mode (§19), STAFF only (§4.2 demoControls). Prompt 13 additions:
// POST /demo/preload, and start/preload take the §19.2 controls as the body.
export const demoRouter = Router();
const staffOnly = requirePermission('demoControls');

demoRouter.get('/demo/status', ...staffOnly, async (_req, res) => {
  res.json(await demoStatus(demoEngine, now()));
});

demoRouter.post('/demo/start', ...staffOnly, async (req, res) => {
  const config = demoConfigSchema.parse(req.body ?? {});
  await demoEngine.start(config);
  res.json(await demoStatus(demoEngine, now()));
});

demoRouter.post('/demo/stop', ...staffOnly, async (_req, res) => {
  demoEngine.stop();
  res.json(await demoStatus(demoEngine, now()));
});

demoRouter.post('/demo/preload', ...staffOnly, async (req, res) => {
  const config = demoConfigSchema.parse(req.body ?? {});
  // Runs in the background; GET /demo/status shows "Preloading 12 of 40".
  void demoEngine.preloadMorning(config).catch(() => undefined);
  res.status(202).json(await demoStatus(demoEngine, now()));
});

demoRouter.post('/demo/reset', ...staffOnly, async (_req, res) => {
  demoEngine.halt();
  await demoEngine.settle();
  const deleted = await resetSimulated(now());
  res.json({ deleted, status: await demoStatus(demoEngine, now()) });
});
