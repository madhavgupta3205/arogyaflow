// PRD §8.4 pipeline. The LLM step is injectable; the default stub returns SKIPPED
// (Prompt 9 plugs in Ollama). The LLM can add symptoms and red flags but never sets the band.
import { performance } from 'node:perf_hooks';
import { getSettings } from '../../models/Settings.js';
import { computeConfidence } from './confidence.js';
import { keywordCheck } from './keywords.js';
import { detectRedFlags, redFlagReason } from './redFlags.js';
import { applyRules } from './rules.js';
import { llmExtractionSchema } from './schema.js';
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

const LLM_TIMEOUT = Symbol('llm-timeout');

/**
 * §8.4 steps 2–3 / §8.10: the extractor races `timeoutMs`; a throw, a timeout or an
 * OK result that fails the §8.7 schema all become FAILED. Never throws, never waits
 * longer than `timeoutMs`.
 */
async function safeExtract(
  extract: LlmExtractor,
  text: string,
  timeoutMs: number,
): Promise<LlmOutcome> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<typeof LLM_TIMEOUT>((resolve) => {
    timer = setTimeout(() => resolve(LLM_TIMEOUT), timeoutMs);
  });
  try {
    const out = await Promise.race([
      // Wrapped so a synchronous throw is caught too.
      Promise.resolve().then(() => extract(text)),
      timeout,
    ]);
    if (out === LLM_TIMEOUT)
      return { status: 'FAILED', raw: { error: `timeout after ${timeoutMs} ms` } };
    if (out.status !== 'OK') return out;
    const parsed = llmExtractionSchema.safeParse(out.data);
    if (!parsed.success) {
      return { status: 'FAILED', raw: { error: 'invalid LLM output', output: out.raw } };
    }
    return { status: 'OK', data: parsed.data, raw: out.raw };
  } catch (err) {
    return { status: 'FAILED', raw: { error: err instanceof Error ? err.message : String(err) } };
  } finally {
    clearTimeout(timer);
  }
}

export interface RunTriageDeps {
  llmExtract?: LlmExtractor;
  /** Overrides Settings `llmTimeoutMs` (§18); read from Settings when a real extractor is used. */
  llmTimeoutMs?: number;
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
  let llm: LlmOutcome = { status: 'SKIPPED' };
  if (freeText && deps.llmExtract) {
    const timeoutMs = deps.llmTimeoutMs ?? (await getSettings()).llmTimeoutMs;
    llm = await safeExtract(deps.llmExtract, freeText, timeoutMs);
  }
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
