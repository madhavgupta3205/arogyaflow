import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { triageInputSchema } from './schema.js';
import { input, triage } from './testHelpers.js';
import { runTriage } from './triageService.js';
import type { LlmExtractor, LlmExtraction } from './types.js';

const extraction = (p: Partial<LlmExtraction> = {}): LlmExtraction => ({
  symptoms: [],
  duration_days: null,
  severity: null,
  red_flags: [],
  language: 'hi',
  summary_en: '',
  ...p,
});

/** Test timeout passed in, so these tests need no Settings document. */
const T = 1000;

describe('runTriage pipeline (§8.4)', () => {
  it('chips only: LLM SKIPPED, HIGH confidence, symptoms = chips', async () => {
    const r = await triage({ chips: ['COUGH', 'FEVER'] });
    expect(r).toMatchObject({
      llmStatus: 'SKIPPED',
      confidence: 'HIGH',
      symptoms: ['FEVER', 'COUGH'],
      suggestedBand: 'PRIORITY',
    });
    expect(r.llmRaw).toBeUndefined();
    expect(r.ms).toBeGreaterThanOrEqual(0);
  });

  it('free text with the default stub: SKIPPED, keyword symptoms merged, MEDIUM', async () => {
    const r = await triage({ chips: ['COUGH'], freeText: '  bukhar bhi hai  ' });
    expect(r).toMatchObject({
      llmStatus: 'SKIPPED',
      freeText: 'bukhar bhi hai',
      symptoms: ['FEVER', 'COUGH'],
      confidence: 'MEDIUM',
    });
  });

  it('unrecognised free text only → LOW, ROUTINE', async () => {
    const r = await triage({ freeText: 'kuch theek nahi lag raha' });
    expect(r).toMatchObject({ confidence: 'LOW', suggestedBand: 'ROUTINE', symptoms: [] });
  });

  it('a throwing extractor gives FAILED and still returns a band', async () => {
    const boom: LlmExtractor = () => Promise.reject(new Error('ollama down'));
    const r = await runTriage(input({ freeText: 'bukhar' }), { llmExtract: boom, llmTimeoutMs: T });
    expect(r).toMatchObject({
      llmStatus: 'FAILED',
      suggestedBand: 'PRIORITY',
      confidence: 'MEDIUM',
    });
    expect(r.llmRaw).toEqual({ error: 'ollama down' });
  });

  it('extractor is not called without free text', async () => {
    let called = false;
    const spy: LlmExtractor = () => {
      called = true;
      return Promise.resolve({ status: 'SKIPPED' });
    };
    await runTriage(input({ chips: ['COUGH'] }), { llmExtract: spy });
    expect(called).toBe(false);
  });

  it('OK extractor: symptoms and red flags merged, invalid keys dropped, band from rules', async () => {
    const raw = { band: 'ROUTINE', note: 'LLM must never set the band' };
    const llm: LlmExtractor = () =>
      Promise.resolve({
        status: 'OK',
        raw,
        data: extraction({
          symptoms: ['CHEST_PAIN', 'NOT_A_CHIP'],
          red_flags: ['BITE', 'NOT_A_FLAG'],
          summary_en: 'Cough, not feeling well.', // faithful: the guard keeps it
        }),
      });
    const r = await runTriage(input({ chips: ['COUGH'], freeText: 'kuch' }), {
      llmExtract: llm,
      llmTimeoutMs: T,
    });
    expect(r.symptoms).toEqual(['COUGH', 'CHEST_PAIN']);
    expect(r.redFlags).toEqual(['BITE']);
    expect(r.suggestedBand).toBe('URGENT');
    expect(r.llmStatus).toBe('OK');
    expect(r.llmRaw).toBe(raw);
    expect(r.summaryEn).toBe('Cough, not feeling well.');
  });

  it('LLM symptoms complete a compound flag with keyword signals', async () => {
    const llm: LlmExtractor = () =>
      Promise.resolve({ status: 'OK', raw: {}, data: extraction({ symptoms: ['CHEST_PAIN'] }) });
    const r = await runTriage(input({ freeText: 'pasina aa raha' }), {
      llmExtract: llm,
      llmTimeoutMs: T,
    });
    expect(r.redFlags).toEqual(['CARDIAC']);
  });

  it('E10 / §8.10: an extractor that never resolves → FAILED within llmTimeoutMs, band still produced', async () => {
    const hang: LlmExtractor = () => new Promise(() => {});
    const t0 = Date.now();
    const r = await runTriage(input({ freeText: 'bukhar' }), {
      llmExtract: hang,
      llmTimeoutMs: 50,
    });
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeGreaterThanOrEqual(45);
    expect(elapsed).toBeLessThan(500);
    expect(r).toMatchObject({
      llmStatus: 'FAILED',
      suggestedBand: 'PRIORITY',
      symptoms: ['FEVER'],
      confidence: 'MEDIUM',
    });
    expect(r.llmRaw).toEqual({ error: 'timeout after 50 ms' });
  });

  it('a synchronous throw in the extractor → FAILED', async () => {
    const boom: LlmExtractor = () => {
      throw new Error('sync boom');
    };
    const r = await runTriage(input({ freeText: 'bukhar' }), { llmExtract: boom, llmTimeoutMs: T });
    expect(r).toMatchObject({ llmStatus: 'FAILED', suggestedBand: 'PRIORITY' });
  });

  it.each<[string, unknown]>([
    ['symptoms not an array', { ...extraction(), symptoms: 'CHEST_PAIN' }],
    ['red_flags missing', { ...extraction(), red_flags: undefined }],
    ['duration_days a string', { ...extraction(), duration_days: '2' }],
    ['negative duration_days', { ...extraction(), duration_days: -1 }],
    ['summary_en missing', { ...extraction(), summary_en: undefined }],
    ['data is null', null],
  ])(
    '§8.4 step 3: malformed OK data (%s) → FAILED, LLM ignored, band from keywords + rules',
    async (_n, data) => {
      const raw = { from: 'ollama' };
      const llm: LlmExtractor = () =>
        Promise.resolve({ status: 'OK', raw, data: data as LlmExtraction });
      const r = await runTriage(input({ chips: ['COUGH'], freeText: 'bukhar' }), {
        llmExtract: llm,
        llmTimeoutMs: T,
      });
      expect(r).toMatchObject({
        llmStatus: 'FAILED',
        suggestedBand: 'PRIORITY',
        symptoms: ['FEVER', 'COUGH'],
        redFlags: [],
      });
      expect(r.llmRaw).toEqual({ error: 'invalid LLM output', output: raw });
      expect(r.summaryEn).toBeUndefined();
    },
  );

  it('§8.7: unknown keys dropped and out-of-enum severity/language discarded, result still OK', async () => {
    const llm: LlmExtractor = () =>
      Promise.resolve({
        status: 'OK',
        raw: {},
        data: {
          ...extraction({ symptoms: ['FEVER'], severity: 'extreme', language: 'klingon' }),
          band: 'ROUTINE',
        } as LlmExtraction,
      });
    const r = await runTriage(input({ freeText: 'kuch' }), { llmExtract: llm, llmTimeoutMs: T });
    expect(r).toMatchObject({ llmStatus: 'OK', symptoms: ['FEVER'], suggestedBand: 'PRIORITY' });
  });

  it('a "band" in LLM output cannot lower a rule band', async () => {
    const llm: LlmExtractor = () =>
      Promise.resolve({ status: 'OK', raw: { band: 'ROUTINE' }, data: extraction() });
    const r = await runTriage(input({ chips: ['HEADACHE'], severity: 'Severe', freeText: 'x' }), {
      llmExtract: llm,
      llmTimeoutMs: T,
    });
    expect(r.suggestedBand).toBe('URGENT');
  });
});

describe('Prompt 9: LLM additions to the pipeline', () => {
  const ok =
    (data: Partial<LlmExtraction>): LlmExtractor =>
    () =>
      Promise.resolve({ status: 'OK', raw: {}, data: extraction(data) });

  it('§8.7: summary_en longer than 20 words is cut to 20, result still OK', async () => {
    const long = Array.from({ length: 30 }, (_, i) => `w${i}`).join(' ');
    const r = await runTriage(input({ freeText: 'bukhar' }), {
      llmExtract: ok({ symptoms: ['FEVER'], summary_en: long }),
      llmTimeoutMs: T,
    });
    expect(r.llmStatus).toBe('OK');
    expect(r.summaryEn!.split(' ')).toHaveLength(20);
    expect(r.summaryEn).toBe(long.split(' ').slice(0, 20).join(' '));
  });

  it('§8.7 example: an LLM signal key (SWEATING) completes CARDIAC with chest pain', async () => {
    // The keywords know neither phrase, so only the LLM can supply both.
    const r = await runTriage(input({ age: 50, freeText: 'dil ghabra raha, bheeg gaye' }), {
      llmExtract: ok({ symptoms: ['CHEST_PAIN', 'SWEATING'] }),
      llmTimeoutMs: T,
    });
    expect(r.symptoms).toEqual(['CHEST_PAIN']); // signals are not symptoms
    expect(r.redFlags).toEqual(['CARDIAC']);
    expect(r.suggestedBand).toBe('URGENT');
  });

  it('E11: text the keywords do not understand, LLM finds symptoms → MEDIUM, band from rules', async () => {
    const r = await runTriage(input({ freeText: 'ਮੈਨੂੰ ਦੋ ਦਿਨਾਂ ਤੋਂ ਬੁਖਾਰ ਹੈ' }), {
      llmExtract: ok({ symptoms: ['FEVER'], language: 'pa' }),
      llmTimeoutMs: T,
    });
    expect(r).toMatchObject({ llmStatus: 'OK', confidence: 'MEDIUM', suggestedBand: 'PRIORITY' });
  });

  it('E11: LLM finds nothing either → LOW (nurse check), ROUTINE', async () => {
    const r = await runTriage(input({ freeText: 'ਕੁਝ ਠੀਕ ਨਹੀਂ ਲੱਗ ਰਿਹਾ' }), {
      llmExtract: ok({ symptoms: [], language: 'other' }),
      llmTimeoutMs: T,
    });
    expect(r).toMatchObject({ llmStatus: 'OK', confidence: 'LOW', suggestedBand: 'ROUTINE' });
  });

  it('LLM and keywords agree on the text → HIGH', async () => {
    const r = await runTriage(input({ chips: ['HEADACHE'], freeText: 'bukhar aur khansi' }), {
      llmExtract: ok({ symptoms: ['FEVER', 'COUGH'] }),
      llmTimeoutMs: T,
    });
    expect(r.confidence).toBe('HIGH');
  });

  it('§8.10: keywords + rules (no LLM) take < 50 ms', async () => {
    await triage({ chips: ['CHEST_PAIN'], freeText: 'warm-up' });
    const t0 = performance.now();
    const r = await triage({
      age: 70,
      chips: ['CHEST_PAIN', 'FEVER'],
      freeText: 'seene mein dard, pasina, saans phool rahi hai, बुखार भी है '.repeat(8),
    });
    expect(performance.now() - t0).toBeLessThan(50);
    expect(r.ms).toBeLessThan(50);
  });
});

describe('triageInputSchema (§8.2)', () => {
  const ok = { age: 30, chips: ['COUGH'], duration: '1–3 days', severity: 'Mild' };
  it('accepts a valid body', () => {
    expect(triageInputSchema.safeParse(ok).success).toBe(true);
    expect(triageInputSchema.safeParse({ ...ok, chips: [], freeText: 'bukhar' }).success).toBe(
      true,
    );
  });
  it.each<[string, Record<string, unknown>]>([
    ['no chip and no text', { ...ok, chips: [] }],
    ['blank text only', { ...ok, chips: [], freeText: '   ' }],
    ['unknown chip', { ...ok, chips: ['NOPE'] }],
    ['age 121', { ...ok, age: 121 }],
    ['text > 500 chars', { ...ok, freeText: 'a'.repeat(501) }],
    ['bad duration', { ...ok, duration: '2 days' }],
    ['bad severity', { ...ok, severity: 'Extreme' }],
  ])('rejects %s', (_name, body) => {
    expect(triageInputSchema.safeParse(body).success).toBe(false);
  });
});
