import express, { type Express } from 'express';
import { errorHandler } from './lib/errors.js';
import { authRouter } from './routes/auth.routes.js';

export function createApp(): Express {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', authRouter);

  app.use(errorHandler);
  return app;
}
