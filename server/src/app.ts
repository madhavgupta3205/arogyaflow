import express, { type Express } from 'express';
import { errorHandler } from './lib/errors.js';
import { apiRouter } from './routes/index.js';
import { env } from './config/env.js';
import { llmMode } from './services/triage/llm.js';

export function createApp(): Express {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    // `llm` lets the e2e refuse a dev server that would call Ollama (Prompt 9);
    // `fusionMethod` one that would run the slow model instead of the baseline (Prompt 10).
    res.json({ ok: true, llm: llmMode(), fusionMethod: env.FUSION_METHOD });
  });
  app.use('/api', apiRouter);

  app.use(errorHandler);
  return app;
}
