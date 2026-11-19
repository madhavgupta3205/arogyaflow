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
      // LLM_MODE=off: deterministic triage, no Ollama (Prompt 9). global-setup checks it.
      command: 'LLM_MODE=off npm run dev -w server',
      cwd: '..',
      url: 'http://localhost:4000/api/health',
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
