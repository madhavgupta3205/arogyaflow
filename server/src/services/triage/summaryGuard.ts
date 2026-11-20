// Prompt 9 review fix: the LLM summary (§8.7 `summary_en`, the Doctor View chief-complaint
// prefill, §11.3) may only restate what the patient said. A small model sometimes adds a
// symptom ("... with rapid breathing" for a sentence that never mentions breathing), so
// the pipeline drops a summary that names any symptom, signal or red flag that is not in
// the final merged triage facts. The Doctor View then falls back to its deterministic
// prefill (symptoms · duration · severity + free text).
//
// "Named" = a hit of the §8.5 keyword config (keywords.ts) or of the check-only
// vocabulary below, on the summary. "Found" (decision 2026-11-20) = the merged symptoms,
// signals and red flags (chips ∪ keyword hits ∪ LLM-extracted, red flags after the §8.5
// rules) plus the check-only vocabulary hits on the free text. So the summary may say
// what the extraction found ("knee pain" for "knees hurting" with JOINT_PAIN extracted),
// but not something even the extraction didn't find.
import { compileTable, keywordCheck, normalize, tableHits } from './keywords.js';
import type { ChipKey, LlmStatus, RedFlagKey, SignalKey } from './types.js';

/**
 * Check-only vocabulary (never used to find symptoms or decide anything): symptom words
 * the triage keywords don't cover, so a summary can't slip them in. Same phrase syntax
 * as keywords.ts. Romanised Hindi and Devanagari entries let the free text "say" them.
 */
export const SUMMARY_CHECK_VOCAB: Partial<Record<ChipKey | SignalKey, readonly string[]>> = {
  BREATHLESSNESS: [
    'breath*', // breath, breathe, breathing, breathless
    'gasp*',
    'wheez*',
    'respirat*',
    'saans',
    'haanf*',
    'hanf*',
    'सांस',
    'हांफ*',
  ],
  CHEST_PAIN: ['chest', 'seene', 'seena', 'chhati', 'chhaati', 'chati', 'सीने', 'सीना', 'छाती'],
  FEVER: [
    'febrile',
    'chill',
    'chills',
    'shiver*',
    'rigor*',
    'kapkapi',
    'thand lag*',
    'कंपकंपी',
    'ठंड लग*',
  ],
  VOMITING: ['nause*', 'retch*', 'ji machla*', 'jee machla*', 'जी मचल*'],
  COUGH: ['phlegm', 'sputum', 'balgam', 'बलगम'],
  FAINTING: ['collaps*', 'syncop*'],
  DIZZINESS: ['lightheaded*', 'light headed*'],
  BLEEDING: ['haemorrhag*', 'hemorrhag*'],
  SWEATING: ['perspir*', 'diaphore*', 'clammy'],
  WEAKNESS: ['tired*', 'fatigue*', 'letharg*', 'exhaust*', 'thakan', 'thakaan', 'थकान'],
  ONGOING: ['lagatar', 'लगातार'],
};

const CHECK_RES = compileTable(SUMMARY_CHECK_VOCAB);

/** Every symptom, signal and direct red-flag key a text names (keywords + check vocabulary). */
export function namedTerms(text: string | undefined): string[] {
  const kw = keywordCheck(text);
  const extra = tableHits(CHECK_RES, normalize(text ?? ''));
  return [
    ...new Set<string>([...kw.keywordSymptoms, ...kw.signals, ...kw.keywordRedFlags, ...extra]),
  ];
}

export interface SummaryCheck {
  ok: boolean;
  /** Terms the summary names that the patient didn't (empty when ok). */
  unsupported: string[];
}

/** The final merged triage facts the summary is checked against. */
export interface FoundFacts {
  /** Merged symptoms: chips ∪ keyword symptoms ∪ LLM symptoms. */
  symptoms: Iterable<ChipKey>;
  /** Keyword ∪ LLM signals. */
  signals: Iterable<SignalKey>;
  /** Final red flags (direct phrases, LLM, and the §8.5 compound rules). */
  redFlags: Iterable<RedFlagKey>;
  freeText?: string | undefined;
}

/** Pure: is every term `summary` names among the found facts (or the free text's terms)? */
export function checkSummary(summary: string, found: FoundFacts): SummaryCheck {
  const allowed = new Set<string>([
    ...found.symptoms,
    ...found.signals,
    ...found.redFlags,
    ...namedTerms(found.freeText),
  ]);
  const unsupported = namedTerms(summary).filter((t) => !allowed.has(t));
  return { ok: unsupported.length === 0, unsupported };
}

/**
 * Only an OK LLM result carries a summary, and a SKIPPED one has no raw output. Applied
 * to what runTriage returns and again to what POST /visits stores.
 */
export function dropNonOkLlmFields<
  T extends { llmStatus: LlmStatus; llmRaw?: unknown; summaryEn?: string | undefined },
>(r: T): T {
  const out = { ...r };
  if (out.llmStatus !== 'OK') delete out.summaryEn;
  if (out.llmStatus === 'SKIPPED') delete out.llmRaw;
  return out;
}
