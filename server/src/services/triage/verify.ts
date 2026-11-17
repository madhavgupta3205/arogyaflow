// Prompt 4 (approved): the Staff Desk sends back the preview's triageResult with the
// registration. The server re-runs the keyword + rules pipeline WITHOUT the LLM
// (fast, deterministic) and refuses a result that is weaker than what the rules
// alone give, so a client can't lower the suggestion or drop a red flag or symptom.
// The LLM can only ADD symptoms and red flags (§8.4), so a genuine result always passes.
// Without the LLM (SKIPPED / FAILED) there is nothing to add: symptoms, red flags,
// suggestedBand and confidence must equal the rules-only run exactly (staff raise a
// band through finalBand + changeReason instead). Reasons are always rebuilt here.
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

export type TriageMismatch =
  | 'INPUT_MISMATCH'
  | 'MISSING_RED_FLAG'
  | 'MISSING_SYMPTOM'
  | 'SUGGESTION_TOO_LOW'
  | 'NOT_RULES_ONLY';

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
  if (rulesOnly.symptoms.some((k) => !result.symptoms.includes(k))) return 'MISSING_SYMPTOM';
  if (isLowerBand(result.suggestedBand, rulesOnly.suggestedBand)) return 'SUGGESTION_TOO_LOW';
  // SKIPPED and FAILED run exactly the rules-only pipeline (same §8.8 branch too).
  if (result.llmStatus !== 'OK') {
    const sameSet = (a: readonly string[], b: readonly string[]) =>
      new Set(a).size === new Set(b).size && a.every((x) => b.includes(x));
    if (
      !sameSet(result.symptoms, rulesOnly.symptoms) ||
      !sameSet(result.redFlags, rulesOnly.redFlags) ||
      result.suggestedBand !== rulesOnly.suggestedBand ||
      result.confidence !== rulesOnly.confidence
    ) {
      return 'NOT_RULES_ONLY';
    }
  }
  return null;
}

/**
 * The result that is stored: the client's (checked) fields, with `reasons` rebuilt
 * from the rules-only run. Prompt 9 adds reasons for approved LLM-added symptoms.
 */
export function verifiedResult(
  result: TriageResultBody,
  rulesOnly: TriageResult,
): TriageResultBody {
  return { ...result, reasons: [...rulesOnly.reasons] };
}

export type TriageVerification =
  { ok: true; result: TriageResultBody } | { ok: false; mismatch: TriageMismatch };

/** Runs the rules-only pipeline (no LLM, no DB), compares, and rebuilds the reasons. */
export async function verifyTriageResult(
  input: TriageInputBody,
  result: TriageResultBody,
): Promise<TriageVerification> {
  const rulesOnly = await runTriage(input); // no extractor → LLM SKIPPED, Settings not read
  const mismatch = compareWithRulesOnly(input, result, rulesOnly);
  return mismatch
    ? { ok: false, mismatch }
    : { ok: true, result: verifiedResult(result, rulesOnly) };
}
