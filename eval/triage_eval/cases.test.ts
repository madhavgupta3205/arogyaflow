// Prompt 9 review: the benchmark must not test what the few-shot examples teach.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FEW_SHOT_EXAMPLES } from '../../server/src/services/triage/llm.js';
import { CHIP_KEYS, RED_FLAG_KEYS } from '../../server/src/services/triage/types.js';

interface Case {
  id: string;
  scenario: string;
  lang: string;
  text: string;
  expectedSymptoms: string[];
  expectedRedFlags: string[];
  acceptableExtraRedFlags: string[];
}
const { cases } = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8')) as {
  cases: Case[];
};
const scenarios = [...new Set(cases.map((c) => c.scenario))];
const chips = (keys: readonly string[]) =>
  keys.filter((k) => (CHIP_KEYS as readonly string[]).includes(k) && k !== 'OTHER');

describe('triage benchmark cases', () => {
  it('10 scenarios × en / Hinglish / Hindi, valid keys, no few-shot sentence reused', () => {
    expect(scenarios).toHaveLength(10);
    for (const s of scenarios) {
      expect(cases.filter((c) => c.scenario === s).map((c) => c.lang)).toEqual([
        'en',
        'hinglish',
        'hi',
      ]);
    }
    const shots = new Set(FEW_SHOT_EXAMPLES.map((e) => e.text));
    for (const c of cases) {
      expect(shots.has(c.text)).toBe(false);
      for (const k of c.expectedSymptoms) expect(CHIP_KEYS).toContain(k);
      for (const k of [...c.expectedRedFlags, ...c.acceptableExtraRedFlags])
        expect(RED_FLAG_KEYS).toContain(k);
    }
  });

  it('no scenario shares a red flag or two symptoms with a few-shot example', () => {
    for (const c of cases) {
      for (const ex of FEW_SHOT_EXAMPLES) {
        const sharedFlags = c.expectedRedFlags.filter((f) => ex.output.red_flags.includes(f));
        const shots = chips(ex.output.symptoms);
        const sharedSymptoms = chips(c.expectedSymptoms).filter((k) => shots.includes(k));
        expect(sharedFlags, `${c.id} vs "${ex.text}"`).toEqual([]);
        expect(sharedSymptoms.length, `${c.id} vs "${ex.text}"`).toBeLessThan(2);
      }
    }
  });

  it('4 scenarios carry red flags, the same in all three phrasings', () => {
    const flagged = scenarios.filter((s) =>
      cases.some((c) => c.scenario === s && c.expectedRedFlags.length > 0),
    );
    expect(flagged).toHaveLength(4);
    for (const s of flagged) {
      const sets = cases.filter((c) => c.scenario === s).map((c) => c.expectedRedFlags.join());
      expect(new Set(sets).size).toBe(1);
    }
  });
});
