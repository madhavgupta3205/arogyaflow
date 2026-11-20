import { describe, expect, it } from 'vitest';
import { signPreview } from './previewToken.js';
import { runTriage } from './triageService.js';
import {
  compareWithRulesOnly,
  isLowerBand,
  triageResultSchema,
  verifyTriageResult,
} from './verify.js';
import type { TriageInputBody } from './schema.js';
import type { TriageResult } from './types.js';

const NOW = new Date('2026-11-16T04:30:00Z');
/** Sign `result` for `input` as POST /triage/preview does; returns verify options. */
const signed = (input: TriageInputBody, result: TriageResult) => ({
  previewToken: signPreview(input, result, NOW).token,
  now: NOW,
});

const chest: TriageInputBody = {
  age: 55,
  chips: ['CHEST_PAIN'],
  freeText: 'seene mein dard aur pasina',
  duration: '<1 day',
  severity: 'Severe',
};
const fever: TriageInputBody = {
  age: 30,
  chips: ['FEVER'],
  duration: '1–3 days',
  severity: 'Moderate',
};

describe('verifyTriageResult (rules-only floor)', () => {
  it('accepts the genuine preview result with its token', async () => {
    for (const input of [chest, fever]) {
      const preview = await runTriage(input);
      const result = triageResultSchema.parse(preview);
      expect(await verifyTriageResult(input, result, signed(input, preview))).toMatchObject({
        ok: true,
      });
    }
  });

  it('Prompt 9 review: the token is required whatever the llmStatus', async () => {
    const result = triageResultSchema.parse(await runTriage(fever));
    for (const llmStatus of ['SKIPPED', 'FAILED', 'OK'] as const) {
      expect(await verifyTriageResult(fever, { ...result, llmStatus })).toEqual({
        ok: false,
        mismatch: 'TOKEN_REQUIRED',
      });
    }
  });

  it('Prompt 9 review: an OK preview relabelled FAILED (LLM red flag dropped) → NOT_SIGNED_RESULT', async () => {
    const input: TriageInputBody = { ...fever, chips: [], freeText: 'a snake bit me' };
    const rulesOnly = await runTriage(input);
    expect(rulesOnly.redFlags).toEqual([]); // the keywords miss "a snake bit"
    const llmPreview: TriageResult = {
      ...rulesOnly,
      symptoms: ['ANIMAL_BITE'],
      redFlags: ['BITE'],
      reasons: ['Animal / snake bite'],
      suggestedBand: 'URGENT',
      llmStatus: 'OK',
    };
    const relabelled = triageResultSchema.parse({ ...rulesOnly, llmStatus: 'FAILED' });
    expect(await verifyTriageResult(input, relabelled, signed(input, llmPreview))).toEqual({
      ok: false,
      mismatch: 'NOT_SIGNED_RESULT',
    });
    const v = await verifyTriageResult(
      input,
      triageResultSchema.parse(llmPreview),
      signed(input, llmPreview),
    );
    expect(v).toMatchObject({ ok: true, result: { redFlags: ['BITE'], llmStatus: 'OK' } });
  });

  it('the signed result must still pass the rules-only floor', async () => {
    const preview = await runTriage(chest);
    const weaker: TriageResult = { ...preview, redFlags: [], suggestedBand: 'ROUTINE' };
    expect(
      await verifyTriageResult(chest, triageResultSchema.parse(weaker), signed(chest, weaker)),
    ).toEqual({ ok: false, mismatch: 'MISSING_RED_FLAG' });
  });

  it('fix 3: a non-OK result never stores summaryEn; SKIPPED never stores llmRaw', async () => {
    const preview = await runTriage(fever); // SKIPPED
    for (const [llmStatus, kept] of [
      ['FAILED', { llmRaw: { error: 'x' } }],
      ['SKIPPED', {}],
    ] as const) {
      const odd: TriageResult = {
        ...preview,
        llmStatus,
        llmRaw: { error: 'x' },
        summaryEn: 'made up',
      };
      const v = await verifyTriageResult(fever, triageResultSchema.parse(odd), signed(fever, odd));
      expect(v.ok).toBe(true);
      if (!v.ok) continue;
      expect(v.result.summaryEn).toBeUndefined();
      expect(v.result.llmRaw).toEqual(kept.llmRaw);
    }
  });

  it('accepts what an LLM may add: more red flags, a higher band', async () => {
    const rulesOnly = await runTriage(fever);
    const result = triageResultSchema.parse({
      ...rulesOnly,
      redFlags: ['RESPIRATORY'],
      suggestedBand: 'URGENT',
      llmStatus: 'OK',
    });
    expect(compareWithRulesOnly(fever, result, rulesOnly)).toBeNull();
  });

  it('rejects changed inputs, a dropped red flag or a lower band', async () => {
    const rulesOnly = await runTriage(chest);
    const ok = triageResultSchema.parse(rulesOnly);
    expect(compareWithRulesOnly(chest, { ...ok, severity: 'Mild' }, rulesOnly)).toBe(
      'INPUT_MISMATCH',
    );
    expect(compareWithRulesOnly(chest, { ...ok, freeText: 'other' }, rulesOnly)).toBe(
      'INPUT_MISMATCH',
    );
    expect(compareWithRulesOnly(chest, { ...ok, chips: [] }, rulesOnly)).toBe('INPUT_MISMATCH');
    expect(compareWithRulesOnly(chest, { ...ok, redFlags: [] }, rulesOnly)).toBe(
      'MISSING_RED_FLAG',
    );
    const feverOnly = await runTriage(fever);
    const low = triageResultSchema.parse({ ...feverOnly, suggestedBand: 'ROUTINE' });
    expect(compareWithRulesOnly(fever, low, feverOnly)).toBe('SUGGESTION_TOO_LOW');
  });

  it('chip order and surrounding spaces do not matter', async () => {
    const input: TriageInputBody = { ...fever, chips: ['FEVER', 'COUGH'], freeText: 'bukhar' };
    const preview = await runTriage(input);
    const opts = signed({ ...input, chips: ['COUGH', 'FEVER'], freeText: ' bukhar  ' }, preview);
    const result = triageResultSchema.parse(preview);
    expect(await verifyTriageResult(input, result, opts)).toMatchObject({ ok: true });
  });

  it('rejects a dropped rules-only symptom', async () => {
    const input: TriageInputBody = { ...fever, freeText: 'khansi bhi hai' };
    const rulesOnly = await runTriage(input);
    expect(rulesOnly.symptoms).toEqual(['FEVER', 'COUGH']);
    const ok = triageResultSchema.parse(rulesOnly);
    expect(compareWithRulesOnly(input, { ...ok, symptoms: ['FEVER'] }, rulesOnly)).toBe(
      'MISSING_SYMPTOM',
    );
    // Extra symptoms are what an LLM may add: fine only when the LLM ran.
    const extra = { ...ok, symptoms: ['FEVER', 'COUGH', 'HEADACHE'] } as typeof ok;
    expect(compareWithRulesOnly(input, { ...extra, llmStatus: 'OK' }, rulesOnly)).toBeNull();
    expect(compareWithRulesOnly(input, extra, rulesOnly)).toBe('NOT_RULES_ONLY');
  });

  it('without the LLM (SKIPPED / FAILED): no extra symptom, red flag or higher band', async () => {
    const rulesOnly = await runTriage(fever);
    expect(rulesOnly).toMatchObject({ redFlags: [], suggestedBand: 'PRIORITY' });
    const ok = triageResultSchema.parse(rulesOnly);
    const tampered = [
      { ...ok, symptoms: [...ok.symptoms, 'HEADACHE'] },
      { ...ok, redFlags: ['RESPIRATORY'] },
      { ...ok, suggestedBand: 'URGENT' },
    ] as (typeof ok)[];
    for (const llmStatus of ['SKIPPED', 'FAILED'] as const) {
      expect(compareWithRulesOnly(fever, { ...ok, llmStatus }, rulesOnly)).toBeNull();
      for (const t of tampered) {
        expect(compareWithRulesOnly(fever, { ...t, llmStatus }, rulesOnly)).toBe('NOT_RULES_ONLY');
      }
    }
    for (const t of tampered) {
      expect(compareWithRulesOnly(fever, { ...t, llmStatus: 'OK' }, rulesOnly)).toBeNull();
    }
  });

  it('without the LLM (SKIPPED / FAILED) confidence must equal the rules-only value', async () => {
    const other: TriageInputBody = { ...fever, chips: ['OTHER'] };
    const rulesOnly = await runTriage(other);
    expect(rulesOnly.confidence).toBe('LOW');
    const ok = triageResultSchema.parse(rulesOnly);
    for (const llmStatus of ['SKIPPED', 'FAILED'] as const) {
      expect(compareWithRulesOnly(other, { ...ok, llmStatus }, rulesOnly)).toBeNull();
      for (const confidence of ['HIGH', 'MEDIUM'] as const) {
        expect(compareWithRulesOnly(other, { ...ok, llmStatus, confidence }, rulesOnly)).toBe(
          'NOT_RULES_ONLY',
        );
      }
    }
    // HIGH → LOW is refused too (it would add a NURSE_CHECK the rules didn't ask for).
    const feverOnly = await runTriage(fever);
    const high = triageResultSchema.parse(feverOnly);
    expect(compareWithRulesOnly(fever, { ...high, confidence: 'LOW' }, feverOnly)).toBe(
      'NOT_RULES_ONLY',
    );
  });

  it('reasons come from the signed preview; edited reasons → NOT_SIGNED_RESULT', async () => {
    const preview = await runTriage(chest);
    const sent = triageResultSchema.parse({ ...preview, reasons: ['Doctor said so'] });
    expect(await verifyTriageResult(chest, sent, signed(chest, preview))).toEqual({
      ok: false,
      mismatch: 'NOT_SIGNED_RESULT',
    });
    const v = await verifyTriageResult(
      chest,
      triageResultSchema.parse(preview),
      signed(chest, preview),
    );
    expect(v).toMatchObject({ ok: true, result: { reasons: preview.reasons } });
    expect(preview.reasons.length).toBeGreaterThan(0);
  });

  it('isLowerBand', () => {
    expect(isLowerBand('ROUTINE', 'PRIORITY')).toBe(true);
    expect(isLowerBand('URGENT', 'PRIORITY')).toBe(false);
    expect(isLowerBand('PRIORITY', 'PRIORITY')).toBe(false);
  });
});
