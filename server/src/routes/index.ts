import { Router } from 'express';
import { HttpError } from '../lib/errors.js';
import { authRouter } from './auth.routes.js';
import { demoRouter } from './demo.routes.js';
import { fusionRouter } from './fusion.routes.js';
import { patientsRouter } from './patients.routes.js';
import { publicRouter } from './public.routes.js';
import { queuesRouter } from './queues.routes.js';
import { referenceRouter } from './reference.routes.js';
import { rosterRouter } from './roster.routes.js';
import { statsRouter } from './stats.routes.js';
import { summaryRouter } from './summary.routes.js';
import { testsRouter } from './tests.routes.js';
import { triageRouter } from './triage.routes.js';
import { visitsRouter } from './visits.routes.js';

/** PRD §17 under /api. */
export const apiRouter = Router();
apiRouter.use('/auth', authRouter);
apiRouter.use(publicRouter);
apiRouter.use(referenceRouter);
apiRouter.use(triageRouter);
apiRouter.use(patientsRouter);
apiRouter.use(summaryRouter);
apiRouter.use(visitsRouter);
apiRouter.use(queuesRouter);
apiRouter.use(rosterRouter);
apiRouter.use(testsRouter);
apiRouter.use(fusionRouter);
apiRouter.use(statsRouter);
apiRouter.use(demoRouter);
// Unknown /api paths → 404 in the §17 error shape.
apiRouter.use((_req, _res, next) => {
  next(new HttpError(404, 'NOT_FOUND', 'No such endpoint'));
});
