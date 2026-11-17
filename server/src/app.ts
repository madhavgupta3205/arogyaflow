import express, { type Express } from 'express';
import { errorHandler } from './lib/errors.js';
import { apiRouter } from './routes/index.js';

export function createApp(): Express {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api', apiRouter);

  app.use(errorHandler);
  return app;
}
