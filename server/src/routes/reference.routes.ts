import { Router } from 'express';
import { authenticate } from '../auth/middleware.js';
import { Department } from '../models/Department.js';
import { Doctor } from '../models/Doctor.js';
import { Room } from '../models/Room.js';
import { getSettings } from '../models/Settings.js';
import { TEST_CATALOGUE } from '../seed/data/testCatalogue.js';

// §17.2 reference data, any logged-in user.
export const referenceRouter = Router();
referenceRouter.use(
  ['/departments', '/rooms', '/doctors', '/tests/catalogue', '/settings'],
  authenticate,
);

referenceRouter.get('/departments', async (_req, res) => {
  res.json({ departments: await Department.find().sort({ code: 1 }).lean() });
});
referenceRouter.get('/rooms', async (_req, res) => {
  res.json({ rooms: await Room.find().sort({ code: 1 }).lean() });
});
referenceRouter.get('/doctors', async (_req, res) => {
  res.json({ doctors: await Doctor.find().sort({ deptCode: 1, name: 1 }).lean() });
});
referenceRouter.get('/tests/catalogue', (_req, res) => {
  res.json({
    tests: Object.entries(TEST_CATALOGUE).map(([key, t]) => ({ key, ...t })),
  });
});
referenceRouter.get('/settings', async (_req, res) => {
  res.json({ settings: await getSettings() });
});
