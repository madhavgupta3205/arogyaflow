// Prompt 9: Staff Desk handling of a triage result (pure; tested).
import type { Band, Confidence } from './domain';

/**
 * §8.8 / AC5: the band preselected in the selector. HIGH and MEDIUM preselect the
 * suggestion; LOW preselects nothing ("Nurse please check", staff must choose).
 * A red flag is handled by the banner (Keep in OPD sets URGENT), so it isn't touched here.
 */
export function initialBandFor(r: { confidence: Confidence; suggestedBand: Band }): Band | null {
  return r.confidence === 'LOW' ? null : r.suggestedBand;
}

/** POST /triage/preview → the result to show and send back, and the signed token beside it. */
export function splitPreview<T extends { previewToken: string; previewExpiresAt: string }>(
  p: T,
): { result: Omit<T, 'previewToken' | 'previewExpiresAt'>; previewToken: string } {
  const { previewToken, previewExpiresAt: _expires, ...result } = p;
  void _expires;
  return { result, previewToken };
}

/**
 * Server answers to POST /visits that mean "run triage again": the signed preview
 * expired, or the result / token no longer matches. Anything else → null.
 */
export function triageRerunReason(code: string | undefined): 'EXPIRED' | 'INVALID' | null {
  if (code === 'TRIAGE_EXPIRED') return 'EXPIRED';
  if (code === 'TRIAGE_MISMATCH' || code === 'TRIAGE_TOKEN_REQUIRED') return 'INVALID';
  return null;
}
