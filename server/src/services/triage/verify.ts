// Prompt 4 (approved): the Staff Desk sends back the preview's triageResult with the
// registration. The server re-runs the keyword + rules pipeline WITHOUT the LLM
// (fast, deterministic) and refuses a result that is weaker than what the rules
// alone give, so a client can't lower the suggestion or drop a red flag. The LLM can
// only ADD symptoms and red flags (§8.4), so a genuine result always passes.
import { z } from 'zod';
import { BANDS, CONFIDENCES, LLM_STATUSES, type Band } from '../../models/enums.js';
import { runTriage } from './triageService.js';
import { CHIP_KEYS, DURATIONS, RED_FLAG_KEYS, SEVERITIES, type TriageResult } from './types.js';
import type { TriageInputBody } from './schema.js';

/** §17.3 `triageResult` as returned by POST /triage/preview. */
export const triageResultSchema = z.object({
  chips: z.array(z.enum(CHIP_KEYS)),
  freeText: z.string().trim().max(500).optional(),
  duration: z.enum(DURATIONS),
  severity: z.enum(SEVERITIES),
  symptoms: z.array(z.enum(CHIP_KEYS)),
  redFlags: z.array(z.enum(RED_FLAG_KEYS)),
  reasons: z.array(z.string().max(300)).max(50),
  suggestedBand: z.enum(BANDS),
  confidence: z.enum(CONFIDENCES),
  llmStatus: z.enum(LLM_STATUSES),
  llmRaw: z.unknown().optional(),
  summaryEn: z.string().max(2000).optional(),
  ms: z.number().nonnegative(),
});
export type TriageResultBody = z.infer<typeof triageResultSchema>;

const BAND_RANK: Record<Band, number> = { ROUTINE: 0, PRIORITY: 1, URGENT: 2 };

/** True if `a` is a lower (less urgent) band than `b`. */
export function isLowerBand(a: Band, b: Band): boolean {
  return BAND_RANK[a] < BAND_RANK[b];
}

export type TriageMismatch = 'INPUT_MISMATCH' | 'MISSING_RED_FLAG' | 'SUGGESTION_TOO_LOW';

/** Pure comparison of a client result against the rules-only result for the same input. */
export function compareWithRulesOnly(
  input: TriageInputBody,
  result: TriageResultBody,
  rulesOnly: TriageResult,
): TriageMismatch | null {
  const sameChips =
    input.chips.length === result.chips.length &&
    [...input.chips].sort().join() === [...result.chips].sort().join();
  const text = (s?: string) => s?.trim() || '';
  if (
    !sameChips ||
    text(input.freeText) !== text(result.freeText) ||
    input.duration !== result.duration ||
    input.severity !== result.severity
  ) {
    return 'INPUT_MISMATCH';
  }
  if (rulesOnly.redFlags.some((f) => !result.redFlags.includes(f))) return 'MISSING_RED_FLAG';
  if (isLowerBand(result.suggestedBand, rulesOnly.suggestedBand)) return 'SUGGESTION_TOO_LOW';
  return null;
}

/** Runs the rules-only pipeline (no LLM, no DB) and compares. */
export async function verifyTriageResult(
  input: TriageInputBody,
  result: TriageResultBody,
): Promise<TriageMismatch | null> {
  const rulesOnly = await runTriage(input); // no extractor → LLM SKIPPED, Settings not read
  return compareWithRulesOnly(input, result, rulesOnly);
}
