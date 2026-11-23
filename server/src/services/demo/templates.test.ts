import { describe, expect, it } from 'vitest';
import { DEPT_CODES } from '../../models/enums.js';
import { runTriage } from '../triage/triageService.js';
import { SYMPTOM_TEMPLATES } from './templates.js';

describe('symptom templates (§19.3, §24)', () => {
  it('~60 templates, at least 18 per language, unique ids', () => {
    expect(SYMPTOM_TEMPLATES.length).toBeGreaterThanOrEqual(60);
    for (const lang of ['en', 'hinglish', 'hi'] as const) {
      expect(SYMPTOM_TEMPLATES.filter((t) => t.lang === lang).length).toBeGreaterThanOrEqual(18);
    }
    expect(new Set(SYMPTOM_TEMPLATES.map((t) => t.id)).size).toBe(SYMPTOM_TEMPLATES.length);
  });

  it('every dept has templates for every band, plus red-flag templates', () => {
    for (const dept of DEPT_CODES) {
      for (const band of ['URGENT', 'PRIORITY', 'ROUTINE'] as const) {
        expect(
          SYMPTOM_TEMPLATES.some((t) => t.dept === dept && t.band === band && !t.redFlag),
        ).toBe(true);
      }
    }
    expect(SYMPTOM_TEMPLATES.filter((t) => t.redFlag).length).toBeGreaterThanOrEqual(6);
    expect(new Set(SYMPTOM_TEMPLATES.filter((t) => t.redFlag).map((t) => t.dept)).size).toBe(3);
  });

  it('Hindi templates are in Devanagari; English ones have none', () => {
    for (const t of SYMPTOM_TEMPLATES) {
      expect(/[ऀ-ॿ]/.test(t.text)).toBe(t.lang === 'hi');
    }
  });

  it.each(SYMPTOM_TEMPLATES.map((t) => [t.id, t] as const))(
    '%s: rules-only triage gives its band and red flag at both ends of its age range',
    async (_id, t) => {
      for (const age of t.ages) {
        const r = await runTriage({
          age,
          chips: t.chips,
          freeText: t.text,
          duration: t.duration,
          severity: t.severity,
        });
        expect(r.suggestedBand).toBe(t.band);
        expect(r.redFlags.length > 0).toBe(t.redFlag);
      }
    },
  );
});
