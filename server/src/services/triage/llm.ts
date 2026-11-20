// PRD §8.7: the triage LLM step on Ollama (`POST /api/chat`). It only EXTRACTS symptoms,
// signals and red flags from the free text; deterministic rules decide the band (§8.4).
// `runTriage` races it against Settings `llmTimeoutMs` and turns any error, timeout or
// invalid output into FAILED (§8.4 step 3, E10), so a token is never blocked (§8.10).
import { performance } from 'node:perf_hooks';
import { env } from '../../config/env.js';
import { getSettings } from '../../models/Settings.js';
import { CHIPS } from './chips.js';
import { SIGNAL_KEYWORDS, SYMPTOM_KEYWORDS } from './keywords.js';
import { RED_FLAG_RULES } from './redFlags.js';
import { LLM_LANGUAGES, LLM_SEVERITIES, SUMMARY_MAX_WORDS } from './schema.js';
import {
  CHIP_KEYS,
  RED_FLAG_KEYS,
  SIGNAL_KEYS,
  type LlmExtraction,
  type LlmExtractor,
  type RedFlagKey,
  type SignalKey,
} from './types.js';

/** §8.7 `keep_alive`: keep the model loaded between registrations. */
export const LLM_KEEP_ALIVE = '30m';
/** The warm-up loads the model from disk, which can take far longer than a triage call. */
export const WARM_UP_TIMEOUT_MS = 120_000;

/** Keys the LLM may put in `symptoms`: §8.3 chips plus the §8.5 text signals. */
export const LLM_SYMPTOM_KEYS = [...CHIP_KEYS, ...SIGNAL_KEYS] as const;

/**
 * §8.7 output schema, sent as Ollama `format` so the model can only produce this shape.
 * Mirrors `llmExtractionSchema` (zod still validates the reply; a test keeps the two in
 * sync). There is deliberately no band field.
 */
export const LLM_FORMAT_SCHEMA = {
  type: 'object',
  properties: {
    symptoms: { type: 'array', items: { type: 'string', enum: [...LLM_SYMPTOM_KEYS] } },
    duration_days: { anyOf: [{ type: 'number', minimum: 0 }, { type: 'null' }] },
    severity: { type: 'string', enum: [...LLM_SEVERITIES] },
    red_flags: { type: 'array', items: { type: 'string', enum: [...RED_FLAG_KEYS] } },
    language: { type: 'string', enum: [...LLM_LANGUAGES] },
    summary_en: { type: 'string' },
  },
  required: ['symptoms', 'duration_days', 'severity', 'red_flags', 'language', 'summary_en'],
  additionalProperties: false,
} as const;

const SIGNAL_GLOSSES: Record<SignalKey, string> = {
  SWEATING: 'sweating',
  LEFT_ARM_PAIN: 'pain in the left arm',
  JAW_PAIN: 'jaw pain',
  ONGOING: 'the symptom is happening right now / has not stopped (e.g. fits still going on)',
  WEAKNESS: 'general weakness or tiredness',
  SEVERE_PAIN: 'severe or unbearable pain',
};

/** Plain-language §8.5 triggers for the prompt (the code rules stay the source of truth). */
const RED_FLAG_TRIGGERS: Record<RedFlagKey, string> = {
  CARDIAC: 'chest pain together with sweating, breathlessness, left arm pain or jaw pain',
  RESPIRATORY: 'severe breathlessness, cannot breathe',
  STROKE: 'sudden weakness of one side, slurred speech or face droop (lakwa)',
  UNCONSCIOUS: 'unconscious, not responding (behosh)',
  ACTIVE_SEIZURE: 'fits / seizure that is still going on now',
  SEVERE_BLEEDING: 'heavy bleeding or bleeding that will not stop',
  SEVERE_BURN: 'a severe or large burn',
  PREGNANCY_DANGER: 'pregnant with bleeding, severe pain or fits',
  POISONING: 'swallowed poison, pesticide or an overdose',
  BITE: 'snake bite or animal bite',
  HEAD_INJURY_SEVERE: 'head injury with vomiting, fainting or unconsciousness',
  SELF_HARM: 'thoughts of suicide or self-harm',
};

/**
 * Example words for a key, taken from the keyword config (§8.5 `keywords.ts`), so the
 * small model learns the Hinglish vocabulary the matcher already knows. Those lists put
 * English first and Hinglish last, so: the first and the last 3 romanised phrases,
 * wildcards removed. Devanagari is left to the chip's Hindi label: it costs many tokens,
 * and every prompt token slows each generated one (Prompt 9 benchmark).
 */
function vocabulary(phrases: readonly string[]): string[] {
  const devanagari = /[\u0900-\u097F]/;
  const latin = phrases
    .map((p) => p.replace(/\*$/, ''))
    .filter((p) => p.length > 2 && !devanagari.test(p));
  return latin.length <= 4 ? latin : [latin[0]!, ...latin.slice(-3)];
}

/**
 * Prompt variants compared by the Prompt 9 benchmark (eval/triage_eval/results/REPORT.md):
 * `vocabulary` adds up to 4 romanised phrases from the keyword config to each key. With
 * llama3.2:3b (the chosen model) it raised pipeline symptom exact from 63.3% to 70% and cut
 * false red flags from 10 to 7, at the same 100% LLM red-flag recall (2026-11-20 run).
 */
export interface PromptOptions {
  vocabulary?: boolean;
}

/** The variant the server uses, chosen with Settings `llmModel` by the benchmark. */
export const SERVER_PROMPT: Required<PromptOptions> = { vocabulary: true };

export function buildSystemPrompt(o: PromptOptions = SERVER_PROMPT): string {
  const reasonByKey = new Map(RED_FLAG_RULES.map((r) => [r.key, r.reason]));
  const words = (phrases: readonly string[]) => (o.vocabulary ? vocabulary(phrases) : []);
  const symptomLines = [
    ...CHIPS.map((c) => {
      const listed = c.key === 'OTHER' ? [] : words(SYMPTOM_KEYWORDS[c.key]);
      return `- ${c.key}: ${c.en} / ${c.hi}${listed.length ? ` (${listed.join(', ')})` : ''}`;
    }),
    ...SIGNAL_KEYS.map((k) => {
      const listed = words(SIGNAL_KEYWORDS[k]);
      return `- ${k}: ${SIGNAL_GLOSSES[k]}${listed.length ? ` (${listed.join(', ')})` : ''}`;
    }),
  ];
  const flagLines = RED_FLAG_KEYS.map(
    (k) => `- ${k}: ${RED_FLAG_TRIGGERS[k]} (${reasonByKey.get(k) ?? k})`,
  );
  return [
    'You help the registration desk of an Indian government hospital OPD.',
    'Your only job is to EXTRACT what the patient reports from their words. Do not diagnose,',
    'do not give advice, and never decide or mention an urgency band, priority or triage level.',
    'The words may be English, Hindi in Devanagari, Hinglish (Hindi in Latin letters) or a mix.',
    '',
    'Return JSON with exactly these fields:',
    '- symptoms: keys from the SYMPTOM list below that the patient actually reports.',
    '  Leave out anything they deny ("no fever", "bukhar nahi hai"). Use OTHER only for a',
    '  real complaint that fits no other key.',
    '- duration_days: how long the main complaint has lasted, in days (hours as a fraction,',
    '  e.g. 2 hours = 0.08). null if not said.',
    '- severity: mild, moderate or severe if the patient says how bad it is, else unknown.',
    '- red_flags: keys from the RED FLAG list ONLY when the words clearly describe that',
    '  danger sign. Otherwise an empty list.',
    '- language: en, hi (Devanagari), hinglish (Hindi in Latin letters), pa (Punjabi) or other.',
    `- summary_en: one plain English sentence of at most ${SUMMARY_MAX_WORDS} words describing`,
    '  the complaint, for the doctor. No diagnosis, no advice.',
    '  summary_en may only restate what the patient said; never add symptoms.',
    '',
    'SYMPTOM keys:',
    ...symptomLines,
    '',
    'RED FLAG keys (danger signs):',
    ...flagLines,
  ].join('\n');
}

/** The system prompt the server sends (SERVER_PROMPT variant). */
export const SYSTEM_PROMPT = buildSystemPrompt();

export interface FewShotExample {
  lang: 'en' | 'hinglish' | 'hi';
  text: string;
  output: LlmExtraction;
}

/** §8.7: 6 few-shot examples — 2 English, 2 Hinglish, 2 Hindi (3 with red flags). */
export const FEW_SHOT_EXAMPLES: readonly FewShotExample[] = [
  {
    lang: 'en',
    text: 'Fever and dry cough for 3 days, feeling tired all the time',
    output: {
      symptoms: ['FEVER', 'COUGH', 'WEAKNESS'],
      duration_days: 3,
      severity: 'unknown',
      red_flags: [],
      language: 'en',
      summary_en: 'Fever and dry cough for 3 days with tiredness',
    },
  },
  {
    lang: 'en',
    text: 'My father has had a tight pain in the chest for an hour, he is sweating a lot and the pain is going into his left arm',
    output: {
      symptoms: ['CHEST_PAIN', 'SWEATING', 'LEFT_ARM_PAIN'],
      duration_days: 0.04,
      severity: 'unknown',
      red_flags: ['CARDIAC'],
      language: 'en',
      summary_en: 'Tight chest pain for 1 hour with heavy sweating, spreading to the left arm',
    },
  },
  {
    lang: 'hinglish',
    text: 'kal seedhi se gir gayi thi, pair mein moch aa gayi aur bahut sujan hai, bukhar nahi hai',
    output: {
      symptoms: ['INJURY_FALL', 'SWELLING'],
      duration_days: 1,
      severity: 'unknown',
      red_flags: [],
      language: 'hinglish',
      summary_en: 'Fell on the stairs yesterday, sprained foot with a lot of swelling, no fever',
    },
  },
  {
    lang: 'hinglish',
    text: 'bachhe ne galti se keede maarne ki dawai pee li, aadhe ghante se ulti kar raha hai',
    output: {
      symptoms: ['POISONING', 'VOMITING'],
      duration_days: 0.02,
      severity: 'unknown',
      red_flags: ['POISONING'],
      language: 'hinglish',
      summary_en: 'Child accidentally drank insecticide and has been vomiting for 30 minutes',
    },
  },
  {
    lang: 'hi',
    text: 'दो हफ़्ते से पेशाब में जलन है और बार-बार पेशाब आता है, हल्का दर्द है',
    output: {
      symptoms: ['URINARY'],
      duration_days: 14,
      severity: 'mild',
      red_flags: [],
      language: 'hi',
      summary_en: 'Burning and frequent urination for two weeks with mild pain',
    },
  },
  {
    lang: 'hi',
    text: 'आधे घंटे पहले अचानक दाएँ हाथ और पैर में कमज़ोरी आ गई, बोलने में दिक्कत हो रही है',
    output: {
      symptoms: ['WEAKNESS_ONE_SIDE', 'SLURRED_SPEECH'],
      duration_days: 0.02,
      severity: 'unknown',
      red_flags: ['STROKE'],
      language: 'hi',
      summary_en:
        'Sudden weakness of the right arm and leg 30 minutes ago with difficulty speaking',
    },
  },
];

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  stream: false;
  format: typeof LLM_FORMAT_SCHEMA;
  options: { temperature: 0 };
  keep_alive: string;
}

/** The exact `/api/chat` body for one free text (§8.7). */
export function buildChatRequest(
  model: string,
  freeText: string,
  prompt: PromptOptions = SERVER_PROMPT,
): ChatRequest {
  const system = prompt === SERVER_PROMPT ? SYSTEM_PROMPT : buildSystemPrompt(prompt);
  const messages: ChatMessage[] = [{ role: 'system', content: system }];
  for (const ex of FEW_SHOT_EXAMPLES) {
    messages.push({ role: 'user', content: ex.text });
    messages.push({ role: 'assistant', content: JSON.stringify(ex.output) });
  }
  messages.push({ role: 'user', content: freeText });
  return {
    model,
    messages,
    stream: false,
    format: LLM_FORMAT_SCHEMA,
    options: { temperature: 0 },
    keep_alive: LLM_KEEP_ALIVE,
  };
}

export interface OllamaOptions {
  baseUrl: string;
  /** A model name, or a function that reads it (Settings `llmModel`) on each call. */
  model: string | (() => Promise<string>);
  fetchImpl?: typeof fetch;
  /** Prompt variant (the benchmark compares them); default SERVER_PROMPT. */
  prompt?: PromptOptions;
}

const trimSlash = (u: string) => u.replace(/\/+$/, '');
const resolveModel = (m: OllamaOptions['model']) =>
  typeof m === 'string' ? Promise.resolve(m) : m();

/**
 * Builds the §8.7 extractor. An HTTP error or a fetch failure throws (→ FAILED in
 * `runTriage`); a reply that isn't JSON returns FAILED; anything else comes back as OK
 * and is validated by zod in `runTriage` (a bad shape → FAILED). `raw` stays small
 * (model, parsed output, ms) because it is signed into the preview token and stored.
 */
export function createOllamaExtractor(o: OllamaOptions): LlmExtractor {
  const doFetch = o.fetchImpl ?? fetch;
  return async (freeText, opts = {}) => {
    const model = await resolveModel(o.model);
    const t0 = performance.now();
    const res = await doFetch(`${trimSlash(o.baseUrl)}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildChatRequest(model, freeText, o.prompt)),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Ollama HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
    }
    const body = (await res.json()) as { message?: { content?: unknown } };
    const content = body.message?.content;
    if (typeof content !== 'string') throw new Error('Ollama reply has no message content');
    const ms = Math.round(performance.now() - t0);
    let output: unknown;
    try {
      output = JSON.parse(content);
    } catch {
      return {
        status: 'FAILED',
        raw: { error: 'invalid JSON from LLM', model, content: content.slice(0, 1000), ms },
      };
    }
    return { status: 'OK', data: output as LlmExtraction, raw: { model, output, ms } };
  };
}

export type WarmUpResult = { ok: true; model: string; ms: number } | { ok: false; error: string };

/** The text of the warm-up request (its answer is ignored). */
export const WARM_UP_TEXT = 'bukhar';

/**
 * §8.7 warm-up on server start: one real triage request, so Ollama loads the model
 * (kept for `keep_alive`) and also caches the long system prompt + few-shot prefix,
 * which makes the first registration as fast as the rest. Never throws.
 */
export async function warmUpLlm(o: OllamaOptions & { timeoutMs?: number }): Promise<WarmUpResult> {
  const doFetch = o.fetchImpl ?? fetch;
  const t0 = performance.now();
  try {
    const model = await resolveModel(o.model);
    const res = await doFetch(`${trimSlash(o.baseUrl)}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildChatRequest(model, WARM_UP_TEXT, o.prompt)),
      signal: AbortSignal.timeout(o.timeoutMs ?? WARM_UP_TIMEOUT_MS),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, error: `HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}` };
    }
    await res.json().catch(() => null);
    return { ok: true, model, ms: Math.round(performance.now() - t0) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// --- The server's extractor (env LLM_MODE / OLLAMA_URL, Settings llmModel) ---

/** Settings `llmModel` (§18), read on every call so a change applies without a restart. */
export const llmModelFromSettings = async () => (await getSettings()).llmModel;
let serverExtractor: LlmExtractor | undefined;
/** `undefined` = follow the env; `null` = no LLM; a function = that extractor (tests). */
let override: LlmExtractor | null | undefined;

export function llmMode(): 'ollama' | 'off' {
  if (override !== undefined) return override ? 'ollama' : 'off';
  return env.LLM_MODE;
}

/** The extractor `POST /triage/preview` uses; `undefined` → the LLM step is SKIPPED. */
export function getTriageExtractor(): LlmExtractor | undefined {
  if (override !== undefined) return override ?? undefined;
  if (env.LLM_MODE === 'off') return undefined;
  serverExtractor ??= createOllamaExtractor({
    baseUrl: env.OLLAMA_URL,
    model: llmModelFromSettings,
  });
  return serverExtractor;
}

/** Tests only: swap the extractor; returns a function that restores the previous one. */
export function setTriageExtractor(next: LlmExtractor | null): () => void {
  const prev = override;
  override = next;
  return () => {
    override = prev;
  };
}

/** Server start: warm the model up in the background and log the outcome. */
export function startLlmWarmUp(log: (line: string) => void = console.log): void {
  if (env.LLM_MODE === 'off') {
    log('LLM off (LLM_MODE=off): triage uses keywords + rules only');
    return;
  }
  void warmUpLlm({ baseUrl: env.OLLAMA_URL, model: llmModelFromSettings }).then((r) =>
    log(
      r.ok
        ? `LLM warm: ${r.model} (${(r.ms / 1000).toFixed(1)} s)`
        : `LLM unavailable: ${r.error} (triage falls back to keywords + rules)`,
    ),
  );
}
