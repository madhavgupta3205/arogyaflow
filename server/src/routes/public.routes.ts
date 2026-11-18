import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import { HttpError } from '../lib/errors.js';
import { getPublicVisit } from '../services/public/visitCard.js';
import { buildRules } from '../services/public/rules.js';
import { buildTvBoard, tvQuerySchema } from '../services/public/tvBoard.js';
import { getSettings } from '../models/Settings.js';

// §17.9 public, no auth.
export const publicRouter = Router();

// 'ownLink': the publicId IS the credential; the card holds only that visit's data.
publicRouter.get(
  '/public/visit/:publicId',
  ...requirePermission('viewOwnVisit'),
  async (req, res) => {
    const { publicId } = z
      .object({ publicId: z.string().regex(/^[A-Za-z0-9_-]{10}$/) })
      .safeParse(req.params).data ?? { publicId: null };
    const card = publicId ? await getPublicVisit(publicId, now()) : null;
    if (!card) throw new HttpError(404, 'NOT_FOUND', 'Visit not found');
    res.json(card);
  },
);

publicRouter.get('/public/tv', ...requirePermission('viewTvBoard'), async (req, res) => {
  const { dept } = tvQuerySchema.parse(req.query);
  res.json(await buildTvBoard(dept, now()));
});

// §13 F6: the queue rules (EN + HI), numbers from Settings.
publicRouter.get('/public/rules', ...requirePermission('viewRules'), async (_req, res) => {
  res.json({ rules: buildRules(await getSettings()) });
});
