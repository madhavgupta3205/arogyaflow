import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // The triage benchmark's pure helpers and case checks live in eval/ (Prompt 9 review).
    include: ['src/**/*.test.ts', '../eval/triage_eval/**/*.test.ts'],
    // Server tests never call Ollama: the LLM step is off unless a test injects a fake
    // extractor (setTriageExtractor) or passes one to runTriage.
    env: { LLM_MODE: 'off' },
  },
});
