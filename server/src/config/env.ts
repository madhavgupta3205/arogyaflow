import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// <repo>/uploads (PRD §9.5 `/uploads/{visitId}/{orderId}/`); gitignored.
const DEFAULT_UPLOADS_DIR = fileURLToPath(new URL('../../../uploads', import.meta.url));

const isProd = process.env.NODE_ENV === 'production';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/arogyaflow'),
  // Dev/test fallback only; production must set a real secret.
  JWT_SECRET: isProd ? z.string().min(16) : z.string().min(1).default('dev-only-arogyaflow-secret'),
  JWT_EXPIRES_IN: z.string().min(1).default('8h'), // PRD §11.1
  UPLOADS_DIR: z.string().min(1).default(DEFAULT_UPLOADS_DIR),
  // PRD §8.7 triage LLM. `off` = no LLM step (llmStatus SKIPPED): server unit tests and
  // the e2e run this way so they never depend on Ollama.
  LLM_MODE: z.enum(['ollama', 'off']).default('ollama'),
  OLLAMA_URL: z.url().default('http://localhost:11434'),
  // PRD §10.4 `method` sent to the fusion service. `average` = the baseline: the e2e runs
  // this way so it stays fast and deterministic. The service URL and timeout are Settings.
  FUSION_METHOD: z.enum(['model', 'average']).default('model'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}

export const env: Env = loadEnv();
