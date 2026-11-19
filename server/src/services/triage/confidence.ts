// PRD §8.8 confidence. Prompt 3 additions: free text + a chip/keyword hit while the LLM is
// SKIPPED or FAILED → MEDIUM; an OTHER-only chip counts as "no recognised symptom".
// Prompt 9 (approved): with the LLM OK, "found symptoms not covered by chips/keywords"
// compares the LLM's symptoms with chips ∪ keyword symptoms; "or vice versa" compares
// only the keyword symptoms found in the free text, because the LLM reads only the free
// text (a ticked chip the patient didn't mention isn't a disagreement). HIGH = they agree.
import type { ChipKey, Confidence, LlmStatus } from './types.js';

export interface ConfidenceInput {
  hasFreeText: boolean;
  chips: readonly ChipKey[];
  /** Symptoms found by keywords.ts in the free text. */
  keywordSymptoms: readonly ChipKey[];
  /** Red flags raised directly by a phrase (also a keyword hit). */
  keywordRedFlags: readonly string[];
  llmStatus: LlmStatus;
  /** Symptoms the LLM extracted (only read when llmStatus is OK). */
  llmSymptoms?: readonly ChipKey[];
}

export function computeConfidence(i: ConfidenceInput): Confidence {
  const covered = new Set<ChipKey>([...i.chips, ...i.keywordSymptoms]);
  covered.delete('OTHER');
  const keywordHit = covered.size > 0 || i.keywordRedFlags.length > 0;

  if (i.llmStatus === 'OK') {
    const llm = new Set(i.llmSymptoms ?? []);
    llm.delete('OTHER');
    if (!keywordHit && llm.size === 0) return 'LOW';
    const llmExtra = [...llm].some((s) => !covered.has(s));
    const keywordExtra = i.keywordSymptoms.some((s) => s !== 'OTHER' && !llm.has(s));
    return llmExtra || keywordExtra ? 'MEDIUM' : 'HIGH';
  }

  // LLM SKIPPED or FAILED
  if (!keywordHit) return 'LOW';
  return i.hasFreeText ? 'MEDIUM' : 'HIGH';
}
