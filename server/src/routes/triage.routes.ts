import { Router } from 'express';
import { requirePermission } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import { getTriageExtractor } from '../services/triage/llm.js';
import { signPreview } from '../services/triage/previewToken.js';
import { runTriage } from '../services/triage/triageService.js';
import { triageInputSchema } from '../services/triage/schema.js';

// §17.3 POST /triage/preview — runs the §8.4 pipeline (with the §8.7 Ollama step unless
// LLM_MODE=off), saves nothing. Rules decide the band; the LLM only extracts.
export const triageRouter = Router();
triageRouter.post('/triage/preview', ...requirePermission('registerPatient'), async (req, res) => {
  const input = triageInputSchema.parse(req.body);
  const result = await runTriage(input, { llmExtract: getTriageExtractor() });
  // The §17.3 fields (suggestedBand, reasons, redFlags, symptoms, confidence, llmStatus,
  // summaryEn, ms) plus the echoed inputs, and (Prompt 9) a signed token over the input
  // and this exact result. The client sends the result back as `triageResult` and the
  // token as `previewToken` in POST /visits; with llmStatus OK the token is required.
  const { token, expiresAt } = signPreview(input, result, now());
  res.json({ ...result, previewToken: token, previewExpiresAt: expiresAt.toISOString() });
});
