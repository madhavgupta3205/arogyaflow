// PRD §8.4 pipeline. The LLM step is injectable (`llm.ts` builds the Ollama one; without
// an extractor the step is SKIPPED). The LLM can add symptoms, signals and red flags but
// never sets the band.
import { performance } from 'node:perf_hooks';
import { getSettings } from '../../models/Settings.js';
import { computeConfidence } from './confidence.js';
import { keywordCheck } from './keywords.js';
import { detectRedFlags, redFlagReason } from './redFlags.js';
import { applyRules } from './rules.js';
import { llmExtractionSchema } from './schema.js';
import { checkSummary, dropNonOkLlmFields } from './summaryGuard.js';
import {
  CHIP_KEYS,
  RED_FLAG_KEYS,
  SIGNAL_KEYS,
  type ChipKey,
  type LlmExtractor,
  type LlmOutcome,
  type RedFlagKey,
  type SignalKey,
  type TriageFacts,
  type TriageInput,
  type TriageResult,
} from './types.js';

/** An extractor that always skips (used where no LLM is wanted). */
export const skippedLlm: LlmExtractor = () => Promise.resolve({ status: 'SKIPPED' });

const isChip = (s: string): s is ChipKey => (CHIP_KEYS as readonly string[]).includes(s);
const isRedFlag = (s: string): s is RedFlagKey => (RED_FLAG_KEYS as readonly string[]).includes(s);
const isSignal = (s: string): s is SignalKey => (SIGNAL_KEYS as readonly string[]).includes(s);

const LLM_TIMEOUT = Symbol('llm-timeout');

/**
 * §8.4 steps 2–3 / §8.10: the extractor races `timeoutMs`; a throw, a timeout or an
 * OK result that fails the §8.7 schema all become FAILED. Never throws, never waits
 * longer than `timeoutMs`. On timeout the extractor's `signal` is aborted, so the
 * HTTP request to Ollama is cancelled rather than left running.
 */
async function safeExtract(
  extract: LlmExtractor,
  text: string,
  timeoutMs: number,
): Promise<LlmOutcome> {
  let timer: NodeJS.Timeout | undefined;
  const abort = new AbortController();
  const timeout = new Promise<typeof LLM_TIMEOUT>((resolve) => {
    timer = setTimeout(() => {
      abort.abort(new Error(`timeout after ${timeoutMs} ms`));
      resolve(LLM_TIMEOUT);
    }, timeoutMs);
  });
  try {
    const out = await Promise.race([
      // Wrapped so a synchronous throw is caught too.
      Promise.resolve().then(() => extract(text, { signal: abort.signal })),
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
  /** The §8.7 step; `undefined` → SKIPPED (LLM_MODE=off, or tests). */
  llmExtract?: LlmExtractor | undefined;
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
  // Chip keys are symptoms; §8.5 signal keys (e.g. SWEATING, the §8.7 example) complete
  // compound red flags like keyword signals do; anything else is dropped.
  const llmSymptoms = llm.status === 'OK' ? llm.data.symptoms.filter(isChip) : [];
  const llmSignals = llm.status === 'OK' ? llm.data.symptoms.filter(isSignal) : [];
  const llmRedFlags = llm.status === 'OK' ? llm.data.red_flags.filter(isRedFlag) : [];

  // 4. merge
  const symptomSet = new Set<ChipKey>([...input.chips, ...kw.keywordSymptoms, ...llmSymptoms]);
  const facts: TriageFacts = {
    symptoms: symptomSet,
    signals: new Set<SignalKey>([...kw.signals, ...llmSignals]),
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

  // 7. summary guard: drop a summary that names anything the merged facts don't have.
  let summaryEn: string | undefined;
  let llmRaw = llm.status !== 'SKIPPED' ? llm.raw : undefined;
  const summary = llm.status === 'OK' ? llm.data.summary_en.trim() : '';
  if (summary) {
    const check = checkSummary(summary, {
      symptoms: symptomSet,
      signals: facts.signals,
      redFlags,
      freeText,
    });
    if (check.ok) summaryEn = summary;
    else if (llmRaw && typeof llmRaw === 'object' && !Array.isArray(llmRaw)) {
      llmRaw = { ...llmRaw, summaryDropped: check.unsupported };
    }
  }

  return dropNonOkLlmFields<TriageResult>({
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
    ...(llmRaw !== undefined ? { llmRaw } : {}),
    ...(summaryEn ? { summaryEn } : {}),
    ms: Math.round(performance.now() - t0),
  });
}
