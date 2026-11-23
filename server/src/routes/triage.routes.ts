import { Router } from 'express';
import { requirePermission } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import { previewTriage } from '../services/triage/preview.js';
import { triageInputSchema } from '../services/triage/schema.js';

// §17.3 POST /triage/preview — runs the §8.4 pipeline (with the §8.7 Ollama step unless
// LLM_MODE=off), saves nothing. Rules decide the band; the LLM only extracts.
// The §17.3 fields (suggestedBand, reasons, redFlags, symptoms, confidence, llmStatus,
// summaryEn, ms) plus the echoed inputs, and (Prompt 9) a signed token over the input
// and this exact result. The client sends the result back as `triageResult` and the
// token as `previewToken` in POST /visits.
export const triageRouter = Router();
triageRouter.post('/triage/preview', ...requirePermission('registerPatient'), async (req, res) => {
  const input = triageInputSchema.parse(req.body);
  res.json(await previewTriage(input, now()));
});
