// §8.7 Ollama extractor, tested with a fake fetch (never the real Ollama).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '../../config/settingsDefaults.js';
import { Settings, SETTINGS_ID, getSettings } from '../../models/Settings.js';
import { useMemoryMongo } from '../../test/memoryMongo.js';
import { input } from './testHelpers.js';
import {
  FEW_SHOT_EXAMPLES,
  LLM_FORMAT_SCHEMA,
  LLM_KEEP_ALIVE,
  LLM_SYMPTOM_KEYS,
  SERVER_PROMPT,
  SYSTEM_PROMPT,
  WARM_UP_TEXT,
  buildSystemPrompt,
  buildChatRequest,
  createOllamaExtractor,
  getTriageExtractor,
  llmMode,
  llmModelFromSettings,
  setTriageExtractor,
  warmUpLlm,
  type ChatRequest,
} from './llm.js';
import { LLM_LANGUAGES, LLM_SEVERITIES, SUMMARY_MAX_WORDS, llmExtractionSchema } from './schema.js';
import { runTriage } from './triageService.js';
import { CHIP_KEYS, RED_FLAG_KEYS, SIGNAL_KEYS, type LlmExtractor } from './types.js';

useMemoryMongo();

const BASE = 'http://ollama.test:11434';
const T = 1000;

interface Call {
  url: string;
  body: Record<string, unknown>;
  signal: AbortSignal | undefined;
}

/** A fetch that records calls and answers with `reply` (a Response or a function). */
function fakeFetch(reply: Response | ((c: Call) => Promise<Response>)) {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      url: String(url),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      signal: init?.signal ?? undefined,
    };
    calls.push(call);
    return typeof reply === 'function' ? reply(call) : reply.clone();
  }) as typeof fetch;
  return { f, calls };
}

const chatReply = (content: unknown, status = 200) =>
  new Response(JSON.stringify({ message: { role: 'assistant', content } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const goodOutput = {
  symptoms: ['FEVER', 'COUGH'],
  duration_days: 2,
  severity: 'moderate',
  red_flags: [],
  language: 'hinglish',
  summary_en: 'Fever and cough for 2 days',
};

const extractorWith = (f: typeof fetch, model: string | (() => Promise<string>) = 'm:1b') =>
  createOllamaExtractor({ baseUrl: BASE, model, fetchImpl: f });

describe('§8.7 request', () => {
  it('POSTs /api/chat with temperature 0, the JSON schema as format and keep_alive 30m', async () => {
    const { f, calls } = fakeFetch(chatReply(JSON.stringify(goodOutput)));
    const r = await runTriage(input({ freeText: 'do din se bukhar aur khansi' }), {
      llmExtract: extractorWith(f, 'qwen2.5:3b'),
      llmTimeoutMs: T,
    });
    expect(r.llmStatus).toBe('OK');
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.url).toBe(`${BASE}/api/chat`);
    const body = c.body as unknown as ChatRequest;
    expect(body).toMatchObject({
      model: 'qwen2.5:3b',
      stream: false,
      options: { temperature: 0 },
      keep_alive: '30m',
    });
    expect(body.format).toEqual(JSON.parse(JSON.stringify(LLM_FORMAT_SCHEMA)));
    // system + 6 few-shot pairs + the patient's words
    expect(body.messages).toHaveLength(14);
    expect(body.messages[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT });
    expect(body.messages.at(-1)).toEqual({ role: 'user', content: 'do din se bukhar aur khansi' });
    expect(body.messages.slice(1, 13).map((m) => m.role)).toEqual(
      Array.from({ length: 6 }, () => ['user', 'assistant']).flat(),
    );
  });

  it('reads the model from Settings llmModel on every call (§18)', async () => {
    await getSettings();
    const { f, calls } = fakeFetch(chatReply(JSON.stringify(goodOutput)));
    const llm = extractorWith(f, llmModelFromSettings);
    await llm('bukhar');
    await Settings.updateOne({ _id: SETTINGS_ID }, { llmModel: 'other-model:1b' });
    await llm('bukhar');
    expect(calls.map((c) => c.body.model)).toEqual([SETTINGS_DEFAULTS.llmModel, 'other-model:1b']);
  });

  it('system prompt: extract only, no diagnosis, no band; lists every symptom, signal and red-flag key', () => {
    expect(SYSTEM_PROMPT).toMatch(/do not diagnose/i);
    expect(SYSTEM_PROMPT).toMatch(/never decide or mention an urgency band/i);
    for (const k of [...CHIP_KEYS, ...SIGNAL_KEYS, ...RED_FLAG_KEYS]) {
      expect(SYSTEM_PROMPT).toContain(`- ${k}: `);
    }
    expect(SYSTEM_PROMPT).toContain(`at most ${SUMMARY_MAX_WORDS} words`);
  });

  it('prompt variants: SERVER_PROMPT by default; `vocabulary` adds keyword phrases', () => {
    expect(SYSTEM_PROMPT).toBe(buildSystemPrompt(SERVER_PROMPT));
    const plain = buildSystemPrompt({ vocabulary: false });
    const vocab = buildSystemPrompt({ vocabulary: true });
    expect(plain).toContain('- FEVER: Fever / बुखार\n');
    expect(vocab).toContain('- FEVER: Fever / बुखार (fever, bukhaar, bukar, taap)');
    expect(vocab.length).toBeGreaterThan(plain.length);
    const sys = (o: { vocabulary: boolean }) => buildChatRequest('m', 'x', o).messages[0]!.content;
    expect(sys({ vocabulary: true })).toBe(vocab);
    expect(buildChatRequest('m', 'x').messages[0]!.content).toBe(SYSTEM_PROMPT);
  });

  it('buildChatRequest is deterministic (same text → same body)', () => {
    expect(buildChatRequest('m', 'x')).toEqual(buildChatRequest('m', 'x'));
  });
});

describe('§8.7 few-shot examples', () => {
  const devanagari = /[ऀ-ॿ]/;

  it('6 examples: 2 English, 2 Hinglish, 2 Hindi, in the right script', () => {
    expect(FEW_SHOT_EXAMPLES).toHaveLength(6);
    const by = (l: string) => FEW_SHOT_EXAMPLES.filter((e) => e.lang === l);
    expect(by('en')).toHaveLength(2);
    expect(by('hinglish')).toHaveLength(2);
    expect(by('hi')).toHaveLength(2);
    for (const e of FEW_SHOT_EXAMPLES) {
      expect(devanagari.test(e.text)).toBe(e.lang === 'hi');
      expect(e.output.language).toBe(e.lang);
    }
  });

  it('every example output passes the zod schema, uses only allowed keys, ≤ 20-word summary', () => {
    for (const e of FEW_SHOT_EXAMPLES) {
      expect(llmExtractionSchema.parse(e.output)).toEqual(e.output);
      for (const s of e.output.symptoms) expect(LLM_SYMPTOM_KEYS).toContain(s);
      for (const f of e.output.red_flags) expect(RED_FLAG_KEYS).toContain(f);
      expect(e.output.summary_en.split(/\s+/).length).toBeLessThanOrEqual(SUMMARY_MAX_WORDS);
      expect(Object.keys(e.output)).not.toContain('band');
    }
    expect(FEW_SHOT_EXAMPLES.filter((e) => e.output.red_flags.length > 0).length).toBe(3);
  });

  it('no example is also a benchmark sentence (eval/triage_eval/cases.json)', () => {
    const file = new URL('../../../../eval/triage_eval/cases.json', import.meta.url);
    const { cases } = JSON.parse(readFileSync(file, 'utf8')) as { cases: { text: string }[] };
    expect(cases).toHaveLength(30);
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    const bench = new Set(cases.map((c) => norm(c.text)));
    for (const e of FEW_SHOT_EXAMPLES) expect(bench.has(norm(e.text))).toBe(false);
  });
});

describe('§8.7 format schema stays in sync with the zod schema', () => {
  it('same required fields, enums and no band', () => {
    expect([...LLM_FORMAT_SCHEMA.required].sort()).toEqual(
      Object.keys(llmExtractionSchema.shape).sort(),
    );
    expect(Object.keys(LLM_FORMAT_SCHEMA.properties).sort()).toEqual(
      Object.keys(llmExtractionSchema.shape).sort(),
    );
    const p = LLM_FORMAT_SCHEMA.properties;
    expect(p.severity.enum).toEqual([...LLM_SEVERITIES]);
    expect(p.language.enum).toEqual([...LLM_LANGUAGES]);
    expect(p.symptoms.items.enum).toEqual([...CHIP_KEYS, ...SIGNAL_KEYS]);
    expect(p.red_flags.items.enum).toEqual([...RED_FLAG_KEYS]);
    expect(JSON.stringify(LLM_FORMAT_SCHEMA)).not.toMatch(/band/i);
  });

  it('every value the format allows is accepted by zod', () => {
    for (const severity of LLM_SEVERITIES) {
      for (const language of LLM_LANGUAGES) {
        const v = { ...goodOutput, severity, language, duration_days: null };
        expect(llmExtractionSchema.safeParse(v).success).toBe(true);
      }
    }
  });
});

describe('§8.4 step 3 / E10: every failure becomes FAILED and never blocks', () => {
  const run = (llm: LlmExtractor, timeout = T) =>
    runTriage(input({ chips: ['COUGH'], freeText: 'bukhar' }), {
      llmExtract: llm,
      llmTimeoutMs: timeout,
    });
  const rulesOnly = { suggestedBand: 'PRIORITY', symptoms: ['FEVER', 'COUGH'], redFlags: [] };

  it('OK: parsed output merged, raw = { model, output, ms }, summary kept', async () => {
    const { f } = fakeFetch(chatReply(JSON.stringify(goodOutput)));
    const r = await run(extractorWith(f));
    expect(r).toMatchObject({
      llmStatus: 'OK',
      symptoms: ['FEVER', 'COUGH'],
      summaryEn: 'Fever and cough for 2 days',
      confidence: 'HIGH',
    });
    expect(r.llmRaw).toMatchObject({ model: 'm:1b', output: goodOutput });
  });

  it('content that is not JSON → FAILED', async () => {
    const { f } = fakeFetch(chatReply('Sure! The patient has fever.'));
    const r = await run(extractorWith(f));
    expect(r).toMatchObject({ llmStatus: 'FAILED', ...rulesOnly });
    expect(r.llmRaw).toMatchObject({ error: 'invalid JSON from LLM' });
    expect(r.summaryEn).toBeUndefined();
  });

  it('JSON of the wrong shape → FAILED (zod)', async () => {
    const { f } = fakeFetch(chatReply(JSON.stringify({ ...goodOutput, symptoms: 'FEVER' })));
    const r = await run(extractorWith(f));
    expect(r).toMatchObject({ llmStatus: 'FAILED', ...rulesOnly });
    expect(r.llmRaw).toMatchObject({ error: 'invalid LLM output' });
  });

  it('HTTP 500 (e.g. model not found) → FAILED', async () => {
    const { f } = fakeFetch(new Response('model "x" not found', { status: 500 }));
    const r = await run(extractorWith(f));
    expect(r).toMatchObject({ llmStatus: 'FAILED', ...rulesOnly });
    expect(r.llmRaw).toEqual({ error: 'Ollama HTTP 500: model "x" not found' });
  });

  it('a reply without message content → FAILED', async () => {
    const { f } = fakeFetch(new Response(JSON.stringify({ done: true }), { status: 200 }));
    expect(await run(extractorWith(f))).toMatchObject({ llmStatus: 'FAILED' });
  });

  it('Ollama down (fetch rejects) → FAILED', async () => {
    const f = (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch;
    const r = await run(extractorWith(f));
    expect(r).toMatchObject({ llmStatus: 'FAILED', ...rulesOnly });
    expect(r.llmRaw).toEqual({ error: 'fetch failed' });
  });

  it('slow Ollama: the request is aborted at llmTimeoutMs → FAILED, band still produced', async () => {
    const { f, calls } = fakeFetch(
      (c) =>
        new Promise<Response>((_resolve, reject) => {
          c.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const t0 = Date.now();
    const r = await run(extractorWith(f), 50);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(r).toMatchObject({ llmStatus: 'FAILED', ...rulesOnly });
    expect(r.llmRaw).toEqual({ error: 'timeout after 50 ms' });
    expect(calls[0]!.signal?.aborted).toBe(true);
  });
});

describe('§8.7 warm-up', () => {
  it('sends one real triage request (loads the model and caches the prompt prefix)', async () => {
    const { f, calls } = fakeFetch(new Response(JSON.stringify({ done: true }), { status: 200 }));
    const r = await warmUpLlm({ baseUrl: `${BASE}/`, model: 'qwen2.5:3b', fetchImpl: f });
    expect(r).toMatchObject({ ok: true, model: 'qwen2.5:3b' });
    expect(calls[0]!.url).toBe(`${BASE}/api/chat`);
    expect(calls[0]!.body).toEqual(
      JSON.parse(JSON.stringify(buildChatRequest('qwen2.5:3b', WARM_UP_TEXT))),
    );
    expect(calls[0]!.body.keep_alive).toBe(LLM_KEEP_ALIVE);
  });

  it('never throws: Ollama down or an HTTP error → { ok: false }', async () => {
    const down = (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch;
    expect(await warmUpLlm({ baseUrl: BASE, model: 'x', fetchImpl: down })).toEqual({
      ok: false,
      error: 'fetch failed',
    });
    const { f } = fakeFetch(new Response('not found', { status: 404 }));
    expect(await warmUpLlm({ baseUrl: BASE, model: 'x', fetchImpl: f })).toEqual({
      ok: false,
      error: 'HTTP 404: not found',
    });
  });
});

describe('server extractor selection', () => {
  let restore: (() => void) | undefined;
  afterEach(() => restore?.());

  it('LLM_MODE=off (the test env) → no extractor, so the step is SKIPPED', async () => {
    expect(llmMode()).toBe('off');
    expect(getTriageExtractor()).toBeUndefined();
    const r = await runTriage(input({ freeText: 'bukhar' }), { llmExtract: getTriageExtractor() });
    expect(r.llmStatus).toBe('SKIPPED');
  });

  it('setTriageExtractor swaps in a fake and restores', () => {
    const fake: LlmExtractor = () => Promise.resolve({ status: 'SKIPPED' });
    restore = setTriageExtractor(fake);
    expect(getTriageExtractor()).toBe(fake);
    expect(llmMode()).toBe('ollama');
    restore();
    restore = undefined;
    expect(getTriageExtractor()).toBeUndefined();
  });
});
