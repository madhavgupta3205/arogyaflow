import { describe, expect, it } from 'vitest';
import { runTriage } from './triageService.js';
import {
  compareWithRulesOnly,
  isLowerBand,
  triageResultSchema,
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
      expect(await verifyTriageResult(input, result)).toBeNull();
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
    expect(await verifyTriageResult(input, result)).toBeNull();
  });

  it('isLowerBand', () => {
    expect(isLowerBand('ROUTINE', 'PRIORITY')).toBe(true);
    expect(isLowerBand('URGENT', 'PRIORITY')).toBe(false);
    expect(isLowerBand('PRIORITY', 'PRIORITY')).toBe(false);
  });
});
