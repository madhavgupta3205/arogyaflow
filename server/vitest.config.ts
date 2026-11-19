import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Server tests never call Ollama: the LLM step is off unless a test injects a fake
    // extractor (setTriageExtractor) or passes one to runTriage.
    env: { LLM_MODE: 'off' },
  },
});
