import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission, requireRole } from '../auth/middleware.js';
import { can } from '../auth/permissions.js';
import { now } from '../lib/clock.js';
import { BANDS, DEPT_CODES } from '../models/enums.js';
import { buildSlip } from '../services/registration/slip.js';
import { listEmergencyHandoff } from '../services/registration/handoff.js';
import {
  emergencyBodySchema,
  registerBodySchema,
  registerEmergency,
  registerPatientVisit,
} from '../services/registration/index.js';
import { TEST_CATALOGUE, type TestKey } from '../seed/data/testCatalogue.js';
import {
  callSpecific,
  changeBand,
  checkInReview,
  completeConsult,
  getVisitDetail,
  markNotHere,
  orderTests,
  refer,
  rejoin,
  searchVisits,
  startConsult,
} from '../services/visits/index.js';
import { ctxOf, idParam, optionalText } from './helpers.js';

export const visitsRouter = Router();

const TEST_KEYS = Object.keys(TEST_CATALOGUE) as [TestKey, ...TestKey[]];
const reason = z.string().trim().min(1).max(500);

const notesSchema = z.object({
  chiefComplaint: optionalText(2000),
  notes: optionalText(4000),
  advice: optionalText(2000),
});
const orderTestsSchema = z
  .object({
    tests: z
      .array(z.object({ testKey: z.enum(TEST_KEYS), note: optionalText(500) }))
      .min(1)
      .max(TEST_KEYS.length)
      .refine((t) => new Set(t.map((x) => x.testKey)).size === t.length, {
        message: 'Each test can be ordered once',
      }),
  })
  .extend(notesSchema.shape);
// §17 addition (Prompt 6 review): Refer also saves the consult/review fields typed on screen.
const referSchema = z
  .object({
    targetDept: z.enum(DEPT_CODES),
    note: z.string().trim().min(1).max(1000),
    band: z.enum(BANDS).optional(),
  })
  .extend(notesSchema.shape);

/** Only the fields that were sent (undefined dropped, so nothing is overwritten by accident). */
function consultNotes(b: { chiefComplaint?: string; notes?: string; advice?: string }) {
  return Object.fromEntries(
    (['chiefComplaint', 'notes', 'advice'] as const)
      .filter((k) => b[k] !== undefined)
      .map((k) => [k, b[k]]),
  );
}
const bandSchema = z.object({ band: z.enum(BANDS), reason });
const callSchema = z.object({ reason: z.string().max(500) });

// ---- §17.3 registration (STAFF) ----
visitsRouter.post('/visits', ...requirePermission('registerPatient'), async (req, res) => {
  const body = registerBodySchema.parse(req.body);
  res.status(201).json(await registerPatientVisit(ctxOf(req), body));
});

visitsRouter.post(
  '/visits/emergency',
  ...requirePermission('redirectEmergency'),
  async (req, res) => {
    const body = emergencyBodySchema.parse(req.body);
    res.status(201).json({ visit: await registerEmergency(ctxOf(req), body) });
  },
);

// §11.2 Emergency handoff panel (§17 addition, Prompt 5b). Before /visits/:id.
visitsRouter.get(
  '/visits/emergency/today',
  ...requirePermission('registerPatient'),
  async (_req, res) => {
    res.json({ items: await listEmergencyHandoff(now()) });
  },
);

// ---- §17.5 read ----
// Registered before /visits/:id so "search" is not taken as an id.
visitsRouter.get('/visits/search', authenticate, requireRole('STAFF'), async (req, res) => {
  const { q } = z.object({ q: z.string().trim().min(1).max(40) }).parse(req.query);
  res.json({ results: await searchVisits(q, now()) });
});

visitsRouter.get(
  '/visits/:id',
  authenticate,
  requireRole('STAFF', 'DOCTOR', 'TECHNICIAN'),
  async (req, res) => {
    // §4.2: patient history is a DOCTOR permission.
    const withHistory = can(req.user!.role, 'viewPatientHistory') !== null;
    res.json(await getVisitDetail(idParam(req), withHistory));
  },
);

// ---- §17.4 call specific (DOCTOR) ----
visitsRouter.post('/visits/:id/call', ...requirePermission('callPatient'), async (req, res) => {
  const { reason: why } = callSchema.parse(req.body);
  const { called } = await callSpecific(ctxOf(req), idParam(req), why);
  res.json({ visit: called });
});

// ---- §17.5 doctor actions ----
visitsRouter.post('/visits/:id/start', ...requirePermission('consultActions'), async (req, res) => {
  res.json({ visit: await startConsult(ctxOf(req), idParam(req)) });
});
visitsRouter.post(
  '/visits/:id/not-here',
  ...requirePermission('consultActions'),
  async (req, res) => {
    res.json({ visit: await markNotHere(ctxOf(req), idParam(req)) });
  },
);
visitsRouter.post(
  '/visits/:id/complete',
  ...requirePermission('consultActions'),
  async (req, res) => {
    const notes = notesSchema.parse(req.body ?? {});
    res.json({ visit: await completeConsult(ctxOf(req), idParam(req), notes) });
  },
);
visitsRouter.post(
  '/visits/:id/order-tests',
  ...requirePermission('consultActions'),
  async (req, res) => {
    const body = orderTestsSchema.parse(req.body);
    const tests = body.tests.map((t) => {
      const c = TEST_CATALOGUE[t.testKey];
      return {
        testKey: t.testKey,
        category: c.category,
        locationCode: c.location,
        ...(t.note ? { note: t.note } : {}),
      };
    });
    const out = await orderTests(ctxOf(req), idParam(req), tests, consultNotes(body));
    res.json(out);
  },
);
visitsRouter.post('/visits/:id/refer', ...requirePermission('consultActions'), async (req, res) => {
  const body = referSchema.parse(req.body);
  res.json(
    await refer(ctxOf(req), idParam(req), {
      targetDept: body.targetDept,
      note: body.note,
      ...(body.band ? { band: body.band } : {}),
      notes: consultNotes(body),
    }),
  );
});

// ---- §17.5 band change (STAFF any visit; DOCTOR 'ownPatient': own CALLED/IN_CONSULT) ----
visitsRouter.post('/visits/:id/band', ...requirePermission('changeBand'), async (req, res) => {
  const { band, reason: why } = bandSchema.parse(req.body);
  res.json({ visit: await changeBand(ctxOf(req), idParam(req), band, why) });
});

// ---- §17.5 staff actions ----
visitsRouter.post('/visits/:id/rejoin', ...requirePermission('rejoinMissed'), async (req, res) => {
  res.json({ visit: await rejoin(ctxOf(req), idParam(req)) });
});
visitsRouter.post(
  '/visits/:id/check-in',
  ...requirePermission('checkInReview'),
  async (req, res) => {
    const ctx = ctxOf(req);
    const visit = await checkInReview(ctx, idParam(req));
    // §17 addition (Prompt 5b): the review slip (§11.2c "prints slip").
    res.json({ visit, slip: await buildSlip(visit, ctx.now) });
  },
);
