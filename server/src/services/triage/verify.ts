// Prompt 4 (approved): the Staff Desk sends back the preview's triageResult with the
// registration. The server re-runs the keyword + rules pipeline WITHOUT the LLM
// (fast, deterministic) and refuses a result that is weaker than what the rules
// alone give, so a client can't lower the suggestion or drop a red flag or symptom.
// Without the LLM (SKIPPED / FAILED) there is nothing to add: symptoms, red flags,
// suggestedBand and confidence must equal the rules-only run exactly (staff raise a
// band through finalBand + changeReason instead).
// Prompt 9 (approved): the client must also send the preview's signed token
// (previewToken.ts). The triageResult must equal the signed one, and the signed result
// (LLM symptoms, red flags, confidence, reasons, summary) is what gets stored.
// Prompt 9 review: the token is required for every llmStatus, not only OK.
import { z } from 'zod';
import { BANDS, CONFIDENCES, LLM_STATUSES, type Band } from '../../models/enums.js';
import { stableStringify, verifyPreview } from './previewToken.js';
import { dropNonOkLlmFields } from './summaryGuard.js';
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
  | 'NOT_RULES_ONLY'
  // Prompt 9 (every llmStatus since the Prompt 9 review):
  | 'TOKEN_REQUIRED'
  | 'TOKEN_INVALID'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_INPUT_MISMATCH'
  | 'NOT_SIGNED_RESULT';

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

export type TriageVerification =
  { ok: true; result: TriageResultBody } | { ok: false; mismatch: TriageMismatch };

export interface VerifyOptions {
  /** The token POST /triage/preview returned (always required, Prompt 9 review). */
  previewToken?: string | undefined;
  now?: Date;
}

/**
 * Prompt 9 review: the token is required whatever the llmStatus, because llmStatus is a
 * client field (an OK result relabelled FAILED with the rules-only fields would otherwise
 * drop an LLM-only red flag). Checks the signature, expiry and input; the client's
 * triageResult must equal the signed one; the signed result must also pass the
 * rules-only floor (second line of defence). Returns the signed result to store.
 */
export async function verifyTriageResult(
  input: TriageInputBody,
  result: TriageResultBody,
  opts: VerifyOptions = {},
): Promise<TriageVerification> {
  if (!opts.previewToken) return { ok: false, mismatch: 'TOKEN_REQUIRED' };
  const check = verifyPreview(opts.previewToken, input, opts.now ?? new Date());
  if (!check.ok) {
    const mismatch =
      check.reason === 'EXPIRED'
        ? 'TOKEN_EXPIRED'
        : check.reason === 'INPUT_MISMATCH'
          ? 'TOKEN_INPUT_MISMATCH'
          : 'TOKEN_INVALID';
    return { ok: false, mismatch };
  }
  const signed = triageResultSchema.safeParse(check.result);
  if (!signed.success) return { ok: false, mismatch: 'TOKEN_INVALID' };
  if (stableStringify(signed.data) !== stableStringify(result)) {
    return { ok: false, mismatch: 'NOT_SIGNED_RESULT' };
  }
  const rulesOnly = await runTriage(input); // no extractor → LLM SKIPPED, Settings not read
  const mismatch = compareWithRulesOnly(input, signed.data, rulesOnly);
  return mismatch ? { ok: false, mismatch } : { ok: true, result: dropNonOkLlmFields(signed.data) };
}
