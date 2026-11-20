import { Router } from 'express';
import path from 'node:path';
import { z } from 'zod';
import { requirePermission } from '../auth/middleware.js';
import { HttpError } from '../lib/errors.js';
import {
  FUSED_FILENAME,
  claimFusion,
  loadFusionPair,
  startFusionRun,
} from '../services/fusion/index.js';
import { getUploadsDir } from '../services/tests/files.js';
import { loadVisit } from '../services/visits/common.js';
import { idParam } from './helpers.js';

// §17.8 Fusion (internal + doctor).
export const fusionRouter = Router();

async function visitOr404(id: string) {
  try {
    return await loadVisit(id);
  } catch {
    throw new HttpError(404, 'NOT_FOUND', 'Visit not found');
  }
}

/** Manual re-run after FAILED (E21). 202: the run continues in the background. */
fusionRouter.post('/fusion/:visitId/run', ...requirePermission('runFusion'), async (req, res) => {
  const visit = await visitOr404(idParam(req, 'visitId'));
  const pair = await loadFusionPair(visit._id);
  if (!pair) {
    throw new HttpError(409, 'NO_FUSION_PAIR', 'This visit has no completed MRI and PET images');
  }
  const claimed = await claimFusion(visit._id, 'manual');
  if (!claimed) {
    throw new HttpError(409, 'FUSION_NOT_FAILED', 'Fusion can only be run again after it failed');
  }
  startFusionRun(claimed, pair);
  res.status(202).json({ visitId: claimed._id.toString(), fusionStatus: claimed.fusionStatus });
});

/**
 * The fused PNG (§10.4), DOCTOR only. `?run=` (optional) is the `fusion.runId` the client
 * has; if a newer run has replaced it, 404, so an image is never cached under another
 * run's key (the client then refetches the visit and asks for the new run).
 */
fusionRouter.get(
  '/fusion/:visitId/image',
  ...requirePermission('viewFusionImage'),
  async (req, res) => {
    const visit = await visitOr404(idParam(req, 'visitId'));
    const { run } = z.object({ run: z.string().max(64).optional() }).parse(req.query);
    if (visit.fusionStatus !== 'READY' || !visit.fusion) {
      throw new HttpError(404, 'FUSION_NOT_READY', 'No fused image for this visit');
    }
    if (run !== undefined && run !== visit.fusion.runId) {
      throw new HttpError(
        404,
        'FUSION_RUN_REPLACED',
        'This fused image was replaced by a newer run',
      );
    }
    res.type('image/png');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Always the fixed name inside the visit's own folder; the stored path is not trusted.
    const root = path.join(getUploadsDir(), visit._id.toString());
    await new Promise<void>((resolve, reject) => {
      res.sendFile(FUSED_FILENAME, { root, dotfiles: 'deny' }, (err) => {
        if (err) reject(new HttpError(404, 'FUSION_NOT_READY', 'No fused image for this visit'));
        else resolve();
      });
    });
  },
);
