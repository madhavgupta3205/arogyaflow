import { Router } from 'express';
import { requirePermission } from '../auth/middleware.js';
import { runTriage } from '../services/triage/triageService.js';
import { triageInputSchema } from '../services/triage/schema.js';

// §17.3 POST /triage/preview — runs the §8.4 pipeline, saves nothing.
// The LLM step is still the stub (Prompt 9 plugs in Ollama); rules decide the band.
export const triageRouter = Router();
triageRouter.post('/triage/preview', ...requirePermission('registerPatient'), async (req, res) => {
  const input = triageInputSchema.parse(req.body);
  // The §17.3 fields (suggestedBand, reasons, redFlags, symptoms, confidence, llmStatus,
  // summaryEn, ms) plus the echoed inputs: the client sends this object back unchanged
  // as `triageResult` in POST /visits.
  res.json(await runTriage(input));
});
