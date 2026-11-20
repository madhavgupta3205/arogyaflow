import { describe, expect, it } from 'vitest';
import { FEW_SHOT_EXAMPLES, SYSTEM_PROMPT } from './llm.js';
import { checkSummary, dropNonOkLlmFields, namedTerms } from './summaryGuard.js';
import { runTriage } from './triageService.js';
import type { LlmExtraction, LlmExtractor, TriageInput } from './types.js';

/** The Prompt 9 smoke test: the summary added "with rapid breathing". */
const SMOKE = 'subah se seene mein bahut tez dard hai, pasina aa raha hai';
const FAITHFUL = 'Severe chest pain since morning with sweating';
const MADE_UP = `${FAITHFUL}, with rapid breathing`;

describe('checkSummary', () => {
  it('drops the smoke-test summary with "with rapid breathing" added', () => {
    expect(checkSummary(MADE_UP, { chips: [], freeText: SMOKE })).toEqual({
      ok: false,
      unsupported: ['BREATHLESSNESS'],
    });
    // A ticked chip doesn't make it said either.
    expect(checkSummary(MADE_UP, { chips: ['CHEST_PAIN'], freeText: SMOKE }).ok).toBe(false);
  });

  it('keeps a faithful summary of the smoke-test sentence', () => {
    expect(checkSummary(FAITHFUL, { chips: [], freeText: SMOKE })).toEqual({
      ok: true,
      unsupported: [],
    });
  });

  it('a chip the staff ticked counts as said', () => {
    const s = 'Fever and cough for two days';
    expect(checkSummary(s, { chips: ['FEVER'], freeText: 'do din se khansi' }).ok).toBe(true);
    expect(checkSummary(s, { chips: [], freeText: 'do din se khansi' }).unsupported).toEqual([
      'FEVER',
    ]);
  });

  it('checks signals and direct red flags too', () => {
    // SWEATING (signal) and UNCONSCIOUS (direct red flag) the patient never mentioned.
    expect(
      checkSummary('Chest pain with sweating', { chips: ['CHEST_PAIN'], freeText: 'chest pain' })
        .unsupported,
    ).toEqual(['SWEATING']);
    expect(
      checkSummary('Fell and is now unconscious', { chips: [], freeText: 'gir gaya' }).unsupported,
    ).toEqual(['UNCONSCIOUS']);
  });

  it('the check-only vocabulary catches words the triage keywords miss', () => {
    expect(namedTerms('rapid breathing')).toEqual(['BREATHLESSNESS']);
    expect(namedTerms('nausea and chills')).toEqual(['FEVER', 'VOMITING']);
    expect(namedTerms('feeling tired')).toEqual(['WEAKNESS']);
    // Patients can say them in Hinglish / Hindi too.
    expect(checkSummary('Breathing trouble', { chips: [], freeText: 'saans tez hai' }).ok).toBe(
      true,
    );
    expect(checkSummary('Breathing trouble', { chips: [], freeText: 'सांस तेज है' }).ok).toBe(true);
  });

  it('a summary that names nothing is kept', () => {
    expect(checkSummary('Not feeling well since yesterday', { chips: [] }).ok).toBe(true);
  });

  it('every few-shot example summary passes (the examples teach the model the rule)', () => {
    for (const ex of FEW_SHOT_EXAMPLES) {
      expect(checkSummary(ex.output.summary_en, { chips: [], freeText: ex.text })).toEqual({
        ok: true,
        unsupported: [],
      });
    }
  });

  it('the system prompt carries the restate-only rule', () => {
    expect(SYSTEM_PROMPT).toContain(
      'summary_en may only restate what the patient said; never add symptoms.',
    );
  });
});

describe('dropNonOkLlmFields', () => {
  const base = { llmRaw: { error: 'x' }, summaryEn: 's' };
  it('OK keeps both; FAILED drops the summary; SKIPPED drops both', () => {
    expect(dropNonOkLlmFields({ ...base, llmStatus: 'OK' as const })).toEqual({
      ...base,
      llmStatus: 'OK',
    });
    expect(dropNonOkLlmFields({ ...base, llmStatus: 'FAILED' as const })).toEqual({
      llmRaw: { error: 'x' },
      llmStatus: 'FAILED',
    });
    expect(dropNonOkLlmFields({ ...base, llmStatus: 'SKIPPED' as const })).toEqual({
      llmStatus: 'SKIPPED',
    });
  });
});

describe('runTriage summary guard', () => {
  const input: TriageInput = {
    age: 55,
    chips: [],
    freeText: SMOKE,
    duration: '<1 day',
    severity: 'Severe',
  };
  const llm =
    (summary_en: string): LlmExtractor =>
    () => {
      const data: LlmExtraction = {
        symptoms: ['CHEST_PAIN', 'SWEATING', 'SEVERE_PAIN'],
        duration_days: 0.2,
        severity: 'severe',
        red_flags: ['CARDIAC'],
        language: 'hinglish',
        summary_en,
      };
      return Promise.resolve({ status: 'OK', data, raw: { model: 'fake', output: data } });
    };

  it('drops summaryEn when the summary adds a symptom; the triage itself is unchanged', async () => {
    const r = await runTriage(input, { llmExtract: llm(MADE_UP), llmTimeoutMs: 1000 });
    expect(r.summaryEn).toBeUndefined();
    expect(r).toMatchObject({
      llmStatus: 'OK',
      redFlags: ['CARDIAC'],
      llmRaw: { model: 'fake', summaryDropped: ['BREATHLESSNESS'] },
    });
    // The rules saw no BREATHLESSNESS: the summary never feeds the triage.
    expect(r.symptoms).toEqual(['CHEST_PAIN']);
  });

  it('keeps a faithful summary', async () => {
    const r = await runTriage(input, { llmExtract: llm(FAITHFUL), llmTimeoutMs: 1000 });
    expect(r.summaryEn).toBe(FAITHFUL);
    expect((r.llmRaw as Record<string, unknown>).summaryDropped).toBeUndefined();
  });

  it('FAILED and SKIPPED results carry no summary; SKIPPED has no llmRaw', async () => {
    const failed = await runTriage(input, {
      llmExtract: () => Promise.reject(new Error('down')),
      llmTimeoutMs: 1000,
    });
    expect(failed).toMatchObject({ llmStatus: 'FAILED', llmRaw: { error: 'down' } });
    expect(failed.summaryEn).toBeUndefined();
    const skipped = await runTriage(input);
    expect(skipped.llmStatus).toBe('SKIPPED');
    expect('llmRaw' in skipped || 'summaryEn' in skipped).toBe(false);
  });
});
