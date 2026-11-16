// PRD §8.4 pipeline. The LLM step is injectable; the default stub returns SKIPPED
// (Prompt 9 plugs in Ollama). The LLM can add symptoms and red flags but never sets the band.
import { performance } from 'node:perf_hooks';
import { computeConfidence } from './confidence.js';
import { keywordCheck } from './keywords.js';
import { detectRedFlags, redFlagReason } from './redFlags.js';
import { applyRules } from './rules.js';
import {
  CHIP_KEYS,
  RED_FLAG_KEYS,
  type ChipKey,
  type LlmExtractor,
  type LlmOutcome,
  type RedFlagKey,
  type TriageFacts,
  type TriageInput,
  type TriageResult,
} from './types.js';

/** Stub LLM step until Prompt 9. */
export const skippedLlm: LlmExtractor = () => Promise.resolve({ status: 'SKIPPED' });

const isChip = (s: string): s is ChipKey => (CHIP_KEYS as readonly string[]).includes(s);
const isRedFlag = (s: string): s is RedFlagKey => (RED_FLAG_KEYS as readonly string[]).includes(s);

async function safeExtract(extract: LlmExtractor, text: string): Promise<LlmOutcome> {
  try {
    return await extract(text);
  } catch (err) {
    return { status: 'FAILED', raw: { error: err instanceof Error ? err.message : String(err) } };
  }
}

export interface RunTriageDeps {
  llmExtract?: LlmExtractor;
}

export async function runTriage(
  input: TriageInput,
  deps: RunTriageDeps = {},
): Promise<TriageResult> {
  const t0 = performance.now();
  const freeText = input.freeText?.trim() || undefined;

  // 1. keywords (always)
  const kw = keywordCheck(freeText);

  // 2–3. LLM (only with free text); any error → FAILED, never blocks
  const llm: LlmOutcome = freeText
    ? await safeExtract(deps.llmExtract ?? skippedLlm, freeText)
    : { status: 'SKIPPED' };
  const llmSymptoms = llm.status === 'OK' ? llm.data.symptoms.filter(isChip) : [];
  const llmRedFlags = llm.status === 'OK' ? llm.data.red_flags.filter(isRedFlag) : [];

  // 4. merge
  const symptomSet = new Set<ChipKey>([...input.chips, ...kw.keywordSymptoms, ...llmSymptoms]);
  const facts: TriageFacts = {
    symptoms: symptomSet,
    signals: new Set(kw.signals),
    directRedFlags: new Set(kw.keywordRedFlags),
    age: input.age,
    duration: input.duration,
    severity: input.severity,
  };
  const redFlags = detectRedFlags(facts, llmRedFlags);

  // 5. rules (skipped when a red flag is present: band defaults to URGENT, §8.9)
  const { band, reasons } =
    redFlags.length > 0
      ? { band: 'URGENT' as const, reasons: redFlags.map(redFlagReason) }
      : applyRules(facts);

  // 6. confidence
  const confidence = computeConfidence({
    hasFreeText: !!freeText,
    chips: input.chips,
    keywordSymptoms: kw.keywordSymptoms,
    keywordRedFlags: kw.keywordRedFlags,
    llmStatus: llm.status,
    llmSymptoms,
  });

  return {
    chips: [...input.chips],
    ...(freeText ? { freeText } : {}),
    duration: input.duration,
    severity: input.severity,
    symptoms: CHIP_KEYS.filter((k) => symptomSet.has(k)),
    redFlags,
    reasons,
    suggestedBand: band,
    confidence,
    llmStatus: llm.status,
    ...(llm.status !== 'SKIPPED' && llm.raw !== undefined ? { llmRaw: llm.raw } : {}),
    ...(llm.status === 'OK' && llm.data.summary_en ? { summaryEn: llm.data.summary_en } : {}),
    ms: Math.round(performance.now() - t0),
  };
}
