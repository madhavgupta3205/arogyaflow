import { describe, expect, it } from 'vitest';
import { runTriage } from './triageService.js';
import {
  compareWithRulesOnly,
  isLowerBand,
  triageResultSchema,
  verifiedResult,
  verifyTriageResult,
} from './verify.js';
import type { TriageInputBody } from './schema.js';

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
  it('accepts the genuine preview result', async () => {
    for (const input of [chest, fever]) {
      const result = triageResultSchema.parse(await runTriage(input));
      expect(await verifyTriageResult(input, result)).toMatchObject({ ok: true });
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
    const result = triageResultSchema.parse({
      ...(await runTriage(input)),
      chips: ['COUGH', 'FEVER'],
      freeText: '  bukhar ',
    });
    expect(await verifyTriageResult(input, result)).toMatchObject({ ok: true });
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

  it('reasons are rebuilt from the rules-only run, never taken from the client', async () => {
    const rulesOnly = await runTriage(chest);
    const sent = triageResultSchema.parse({ ...rulesOnly, reasons: ['Doctor said so'] });
    expect(verifiedResult(sent, rulesOnly).reasons).toEqual(rulesOnly.reasons);
    const v = await verifyTriageResult(chest, sent);
    expect(v).toEqual({ ok: true, result: { ...sent, reasons: rulesOnly.reasons } });
    expect(rulesOnly.reasons.length).toBeGreaterThan(0);
  });

  it('isLowerBand', () => {
    expect(isLowerBand('ROUTINE', 'PRIORITY')).toBe(true);
    expect(isLowerBand('URGENT', 'PRIORITY')).toBe(false);
    expect(isLowerBand('PRIORITY', 'PRIORITY')).toBe(false);
  });
});
