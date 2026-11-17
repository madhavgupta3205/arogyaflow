import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import { lookupPatient, phoneSchema } from '../services/patients/index.js';

// §17.3 GET /patients/lookup?phone=
export const patientsRouter = Router();
patientsRouter.get(
  '/patients/lookup',
  ...requirePermission('registerPatient'),
  async (req, res) => {
    const { phone } = z.object({ phone: phoneSchema }).parse(req.query);
    res.json(await lookupPatient(phone, now()));
  },
);
