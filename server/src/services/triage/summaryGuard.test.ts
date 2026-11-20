import { describe, expect, it } from 'vitest';
import { FEW_SHOT_EXAMPLES, SYSTEM_PROMPT } from './llm.js';
import { checkSummary, dropNonOkLlmFields, namedTerms, type FoundFacts } from './summaryGuard.js';
import { runTriage } from './triageService.js';
import {
  CHIP_KEYS,
  RED_FLAG_KEYS,
  SIGNAL_KEYS,
  type LlmExtraction,
  type LlmExtractor,
  type TriageInput,
} from './types.js';

/** The Prompt 9 smoke test: the summary added "with rapid breathing". */
const SMOKE = 'subah se seene mein bahut tez dard hai, pasina aa raha hai';
const FAITHFUL = 'Severe chest pain since morning with sweating';
const MADE_UP = `${FAITHFUL}, with rapid breathing`;

/** Found facts with only free text and chips (no LLM), as keywordCheck would give. */
const found = (o: Partial<FoundFacts> = {}): FoundFacts => ({
  symptoms: [],
  signals: [],
  redFlags: [],
  ...o,
});
/** The smoke-test merge: CHEST_PAIN (LLM; the keywords miss "seene mein bahut tez dard"),
 * SWEATING + SEVERE_PAIN (keywords), CARDIAC (rules). */
const smokeFound = found({
  symptoms: ['CHEST_PAIN'],
  signals: ['SWEATING', 'SEVERE_PAIN'],
  redFlags: ['CARDIAC'],
  freeText: SMOKE,
});

describe('checkSummary (against the merged facts)', () => {
  it('still drops the smoke-test summary with "with rapid breathing" added', () => {
    expect(checkSummary(MADE_UP, smokeFound)).toEqual({
      ok: false,
      unsupported: ['BREATHLESSNESS'],
    });
  });

  it('keeps a faithful summary of the smoke-test sentence', () => {
    expect(checkSummary(FAITHFUL, smokeFound)).toEqual({ ok: true, unsupported: [] });
  });

  it('"knees hurting" with JOINT_PAIN extracted by the LLM: "knee pain" is kept', () => {
    const freeText = 'My knees have been hurting for months, worse when I climb stairs';
    const summary = 'Knee pain for months, worse when climbing stairs';
    expect(checkSummary(summary, found({ symptoms: ['JOINT_PAIN'], freeText })).ok).toBe(true);
    // Without the extraction (keywords alone miss "knees hurting") it would be dropped.
    expect(checkSummary(summary, found({ freeText })).unsupported).toEqual(['JOINT_PAIN']);
  });

  it('a chip the staff ticked is part of the merge', () => {
    const s = 'Fever and cough for two days';
    const freeText = 'do din se khansi';
    expect(checkSummary(s, found({ symptoms: ['FEVER', 'COUGH'], freeText })).ok).toBe(true);
    expect(checkSummary(s, found({ symptoms: ['COUGH'], freeText })).unsupported).toEqual([
      'FEVER',
    ]);
  });

  it('checks signals and direct red flags too', () => {
    expect(
      checkSummary('Chest pain with sweating', found({ symptoms: ['CHEST_PAIN'] })).unsupported,
    ).toEqual(['SWEATING']);
    expect(
      checkSummary(
        'Fell and is now unconscious',
        found({ symptoms: ['INJURY_FALL'], freeText: 'gir gaya' }),
      ).unsupported,
    ).toEqual(['UNCONSCIOUS']);
    expect(
      checkSummary(
        'Fell and is now unconscious',
        found({ symptoms: ['INJURY_FALL'], redFlags: ['UNCONSCIOUS'] }),
      ).ok,
    ).toBe(true);
  });

  it('the check-only vocabulary catches words the triage keywords miss', () => {
    expect(namedTerms('rapid breathing')).toEqual(['BREATHLESSNESS']);
    expect(namedTerms('nausea and chills')).toEqual(['FEVER', 'VOMITING']);
    expect(namedTerms('feeling tired')).toEqual(['WEAKNESS']);
    // Patients can say them in Hinglish / Hindi too.
    expect(checkSummary('Breathing trouble', found({ freeText: 'saans tez hai' })).ok).toBe(true);
    expect(checkSummary('Breathing trouble', found({ freeText: 'सांस तेज है' })).ok).toBe(true);
  });

  it('a summary that names nothing is kept', () => {
    expect(checkSummary('Not feeling well since yesterday', found()).ok).toBe(true);
  });

  it('every few-shot example summary passes against its own extraction', () => {
    for (const ex of FEW_SHOT_EXAMPLES) {
      const keys = ex.output.symptoms;
      const f = found({
        symptoms: CHIP_KEYS.filter((k) => keys.includes(k)),
        signals: SIGNAL_KEYS.filter((k) => keys.includes(k)),
        redFlags: RED_FLAG_KEYS.filter((k) => ex.output.red_flags.includes(k)),
        freeText: ex.text,
      });
      expect(checkSummary(ex.output.summary_en, f)).toEqual({ ok: true, unsupported: [] });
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

  it('keeps a summary of what only the LLM found ("knees hurting" → JOINT_PAIN)', async () => {
    const knees: LlmExtractor = () => {
      const data: LlmExtraction = {
        symptoms: ['JOINT_PAIN'],
        duration_days: 90,
        severity: 'unknown',
        red_flags: [],
        language: 'en',
        summary_en: 'Knee pain for months, worse when climbing stairs',
      };
      return Promise.resolve({ status: 'OK', data, raw: { model: 'fake', output: data } });
    };
    const r = await runTriage(
      { ...input, freeText: 'My knees have been hurting for months, worse when I climb stairs' },
      { llmExtract: knees, llmTimeoutMs: 1000 },
    );
    expect(r.symptoms).toEqual(['JOINT_PAIN']);
    expect(r.summaryEn).toBe('Knee pain for months, worse when climbing stairs');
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
