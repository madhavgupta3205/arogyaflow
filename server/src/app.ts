import express, { type Express } from 'express';
import { errorHandler } from './lib/errors.js';
import { apiRouter } from './routes/index.js';
import { llmMode } from './services/triage/llm.js';

export function createApp(): Express {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    // `llm` lets the e2e refuse a dev server that would call Ollama (Prompt 9).
    res.json({ ok: true, llm: llmMode() });
  });
  app.use('/api', apiRouter);

  app.use(errorHandler);
  return app;
}
