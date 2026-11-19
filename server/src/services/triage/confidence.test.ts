import { describe, expect, it } from 'vitest';
import { computeConfidence, type ConfidenceInput } from './confidence.js';

const base: ConfidenceInput = {
  hasFreeText: false,
  chips: [],
  keywordSymptoms: [],
  keywordRedFlags: [],
  llmStatus: 'SKIPPED',
};

describe('§8.8 confidence', () => {
  it.each<[string, Partial<ConfidenceInput>, string]>([
    // LLM SKIPPED (current behaviour)
    ['no free text, ≥ 1 chip → HIGH', { chips: ['COUGH'] }, 'HIGH'],
    ['only OTHER chip → LOW', { chips: ['OTHER'] }, 'LOW'],
    ['free text + chip, SKIPPED → MEDIUM', { hasFreeText: true, chips: ['COUGH'] }, 'MEDIUM'],
    [
      'free text + keyword hit, SKIPPED → MEDIUM',
      { hasFreeText: true, keywordSymptoms: ['FEVER'] },
      'MEDIUM',
    ],
    [
      'free text + direct red-flag phrase, SKIPPED → MEDIUM',
      { hasFreeText: true, keywordRedFlags: ['UNCONSCIOUS'] },
      'MEDIUM',
    ],
    ['free text, no hit, SKIPPED → LOW', { hasFreeText: true }, 'LOW'],
    ['free text + OTHER only, no hit → LOW', { hasFreeText: true, chips: ['OTHER'] }, 'LOW'],
    // LLM FAILED
    [
      'free text + chip, FAILED → MEDIUM',
      { hasFreeText: true, chips: ['COUGH'], llmStatus: 'FAILED' },
      'MEDIUM',
    ],
    ['free text, no hit, FAILED → LOW', { hasFreeText: true, llmStatus: 'FAILED' }, 'LOW'],
    // LLM OK
    [
      'OK, LLM symptoms = chips/keywords → HIGH',
      {
        hasFreeText: true,
        chips: ['COUGH'],
        keywordSymptoms: ['FEVER'],
        llmStatus: 'OK',
        llmSymptoms: ['FEVER', 'COUGH'],
      },
      'HIGH',
    ],
    [
      'OK, LLM found an extra symptom → MEDIUM',
      { hasFreeText: true, chips: ['COUGH'], llmStatus: 'OK', llmSymptoms: ['COUGH', 'FEVER'] },
      'MEDIUM',
    ],
    [
      'OK, a ticked chip the free text never mentions is not a disagreement → HIGH',
      {
        hasFreeText: true,
        chips: ['COUGH', 'FEVER'],
        keywordSymptoms: ['COUGH'],
        llmStatus: 'OK',
        llmSymptoms: ['COUGH'],
      },
      'HIGH',
    ],
    [
      'OK, keywords found a symptom in the text the LLM missed → MEDIUM (vice versa)',
      {
        hasFreeText: true,
        chips: ['COUGH'],
        keywordSymptoms: ['FEVER'],
        llmStatus: 'OK',
        llmSymptoms: ['COUGH'],
      },
      'MEDIUM',
    ],
    [
      'OK, LLM symptom already ticked as a chip → HIGH',
      { hasFreeText: true, chips: ['FEVER'], llmStatus: 'OK', llmSymptoms: ['FEVER'] },
      'HIGH',
    ],
    [
      'E11: OK, no keyword hit, the LLM found symptoms → MEDIUM',
      { hasFreeText: true, llmStatus: 'OK', llmSymptoms: ['FEVER'] },
      'MEDIUM',
    ],
    [
      'E11: OK, no keyword hit and the LLM found nothing → LOW',
      { hasFreeText: true, llmStatus: 'OK', llmSymptoms: [] },
      'LOW',
    ],
    [
      'OK, nothing recognised anywhere → LOW',
      { hasFreeText: true, chips: ['OTHER'], llmStatus: 'OK', llmSymptoms: [] },
      'LOW',
    ],
  ])('%s', (_name, p, expected) => {
    expect(computeConfidence({ ...base, ...p })).toBe(expected);
  });
});
