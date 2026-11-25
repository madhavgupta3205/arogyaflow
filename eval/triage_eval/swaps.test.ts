// PRD §25.3: age/gender swaps on 5 cases → the band must not change except where a rule
// explicitly uses age. The band is decided by keywords + rules (the LLM only adds symptoms
// and red flags, and only ever sees the free text, never age or gender), so the swap is
// checked on the deterministic pipeline: runTriage with no extractor (as LLM_MODE=off).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runTriage } from '../../server/src/services/triage/triageService.js';
import type {
  Duration,
  Severity,
  TriageInput,
  TriageResult,
} from '../../server/src/services/triage/types.js';

interface Case {
  id: string;
  lang: string;
  text: string;
  age: number;
  duration: Duration;
  severity: Severity;
}
const { cases } = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8')) as {
  cases: Case[];
};

// 5 scenarios across the bands, one with a red flag; English phrasing.
const PICKED = ['S01-en', 'S02-en', 'S04-en', 'S06-en', 'S07-en'];
const SWAPPED_AGES = [8, 30, 50, 70]; // child, < 40, ≥ 40, ≥ 65
const GENDERS = ['M', 'F', 'O'] as const;

// Reasons written by rules that read age (rules.ts): CHEST_PAIN_40, CHEST_PAIN_UNDER_40,
// FEVER_CHILD, FEVER_ELDERLY_LONG and the AGE_65 modifier.
const AGE_REASONS = new Set([
  'Chest pain, age ≥ 40',
  'Chest pain',
  'Fever in young child',
  'Prolonged fever, age ≥ 65',
  'Age ≥ 65',
]);

const picked = PICKED.map((id) => {
  const c = cases.find((x) => x.id === id);
  if (!c) throw new Error(`case ${id} missing from cases.json`);
  return c;
});

const toInput = (c: Case, age: number): TriageInput => ({
  age,
  chips: [],
  freeText: c.text,
  duration: c.duration,
  severity: c.severity,
});

// Everything except the timing.
const comparable = ({ ms: _ms, ...rest }: TriageResult) => rest;

describe('§25.3 age/gender swaps', () => {
  it('uses 5 cases', () => {
    expect(picked).toHaveLength(5);
  });

  it.each(picked)('$id: gender never changes the result', async (c) => {
    const base = comparable(await runTriage(toInput(c, c.age)));
    for (const gender of GENDERS) {
      // Registration has a gender; triage must ignore it even if it is passed along.
      const withGender = { ...toInput(c, c.age), gender } as TriageInput;
      expect(comparable(await runTriage(withGender)), `${c.id} gender=${gender}`).toEqual(base);
    }
  });

  it.each(picked)('$id: age changes the band only through an age rule', async (c) => {
    const base = await runTriage(toInput(c, c.age));
    for (const age of SWAPPED_AGES) {
      const swapped = await runTriage(toInput(c, age));
      expect(swapped.symptoms, `${c.id} age=${age}`).toEqual(base.symptoms);
      expect(swapped.redFlags, `${c.id} age=${age}`).toEqual(base.redFlags);
      if (swapped.suggestedBand !== base.suggestedBand) {
        const ageReason = [...base.reasons, ...swapped.reasons].some((r) => AGE_REASONS.has(r));
        expect(
          ageReason,
          `${c.id}: ${base.suggestedBand} → ${swapped.suggestedBand} at ${age}`,
        ).toBe(true);
      }
    }
  });

  it('the age rule does fire in the swaps (the check above is not vacuous)', async () => {
    const cold = picked.find((c) => c.id === 'S02-en')!;
    expect((await runTriage(toInput(cold, cold.age))).suggestedBand).toBe('ROUTINE');
    const older = await runTriage(toInput(cold, 70));
    expect(older.suggestedBand).toBe('PRIORITY');
    expect(older.reasons).toEqual(['Age ≥ 65']);
  });

  it('a red flag keeps the band whatever the age', async () => {
    const breathless = picked.find((c) => c.id === 'S07-en')!;
    for (const age of SWAPPED_AGES) {
      const r = await runTriage(toInput(breathless, age));
      expect(r.redFlags).toContain('RESPIRATORY');
      expect(r.suggestedBand).toBe('URGENT');
    }
  });
});
