import { execSync } from 'node:child_process';
import path from 'node:path';

const HEALTH = 'http://localhost:4000/api/health';

// Reset to the demo seed so tokens and queues start from a known state.
// Prompt 9: the e2e must not depend on Ollama, so the server has to run with LLM_MODE=off
// (playwright.config starts it that way). A reused `npm run dev` with the LLM on would
// make triage results depend on the model, so refuse to run against it.
export default async function globalSetup() {
  const res = await fetch(HEALTH);
  const health = (await res.json()) as { llm?: string; fusionMethod?: string };
  if (health.llm !== 'off') {
    throw new Error(
      `The server at ${HEALTH} has the LLM on (llm: ${String(health.llm)}). ` +
        'Stop it and let Playwright start one, or run it with LLM_MODE=off npm run dev.',
    );
  }
  // Prompt 10: fusion runs the averaging baseline in the e2e (fast, deterministic).
  if (health.fusionMethod !== 'average') {
    throw new Error(
      `The server at ${HEALTH} fuses with method=${String(health.fusionMethod)}. ` +
        'Stop it and let Playwright start one, or run it with FUSION_METHOD=average.',
    );
  }
  execSync('npm run seed -w server', {
    cwd: path.resolve(import.meta.dirname, '../..'),
    stdio: 'inherit',
  });
}
