import { defineConfig } from '@playwright/test';

// End-to-end tests against the real server + client (Mongo must be running).
// Reuses a running `npm run dev`; otherwise starts both. globalSetup reseeds the DB.
export default defineConfig({
  testDir: './e2e',
  outputDir: './.e2e-results',
  globalSetup: './e2e/global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    viewport: { width: 1366, height: 768 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      // LLM_MODE=off: deterministic triage, no Ollama (Prompt 9). FUSION_METHOD=average:
      // the fast, deterministic fusion baseline (Prompt 10). global-setup checks both.
      command: 'LLM_MODE=off FUSION_METHOD=average npm run dev -w server',
      cwd: '..',
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      // The fusion service without loading SwinFusion (method=average only). A running
      // `npm run dev` service (model loaded) is reused; average works there too.
      command: 'FUSION_MODEL=off fusion-service/run.sh',
      cwd: '..',
      url: 'http://localhost:8001/health',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'npm run dev -w client',
      cwd: '..',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
