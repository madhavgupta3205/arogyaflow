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
    // LLM OK (ready for Prompt 9)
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
      'OK, chips have a symptom the LLM missed → MEDIUM',
      { hasFreeText: true, chips: ['COUGH', 'FEVER'], llmStatus: 'OK', llmSymptoms: ['COUGH'] },
      'MEDIUM',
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
