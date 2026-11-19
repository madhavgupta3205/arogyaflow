import { describe, expect, it } from 'vitest';
import { initialBandFor, splitPreview, triageRerunReason } from './triage-result';

describe('§8.8 preselection', () => {
  it.each([
    ['HIGH', 'PRIORITY'],
    ['MEDIUM', 'PRIORITY'],
    ['LOW', null],
  ] as const)('%s → %s', (confidence, band) => {
    expect(initialBandFor({ confidence, suggestedBand: 'PRIORITY' })).toBe(band);
  });
});

describe('signed preview', () => {
  it('splits the token off; the result is sent back without it', () => {
    const p = {
      suggestedBand: 'URGENT',
      llmStatus: 'OK',
      previewToken: 'body.sig',
      previewExpiresAt: '2026-11-19T05:15:00.000Z',
    };
    const { result, previewToken } = splitPreview(p);
    expect(previewToken).toBe('body.sig');
    expect(result).toEqual({ suggestedBand: 'URGENT', llmStatus: 'OK' });
  });

  it('server codes that mean "run triage again"', () => {
    expect(triageRerunReason('TRIAGE_EXPIRED')).toBe('EXPIRED');
    expect(triageRerunReason('TRIAGE_MISMATCH')).toBe('INVALID');
    expect(triageRerunReason('TRIAGE_TOKEN_REQUIRED')).toBe('INVALID');
    expect(triageRerunReason('DUPLICATE_VISIT')).toBeNull();
    expect(triageRerunReason(undefined)).toBeNull();
  });
});
