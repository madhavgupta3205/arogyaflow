// Prompt 9: the signed triage preview (pure; no DB, no LLM).
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  TRIAGE_PREVIEW_TTL_MS,
  canonicalInput,
  previewKey,
  signPreview,
  stableStringify,
  verifyPreview,
} from './previewToken.js';
import type { TriageInputBody } from './schema.js';
import { runTriage } from './triageService.js';

const NOW = new Date('2026-11-19T05:00:00Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);
const input: TriageInputBody = {
  age: 50,
  chips: ['FEVER', 'COUGH'],
  freeText: 'seene mein dard',
  duration: '<1 day',
  severity: 'Moderate',
};

async function signed() {
  const result = await runTriage(input);
  return { result, ...signPreview(input, result, NOW) };
}

describe('signed triage preview', () => {
  it('round trip: the signed result comes back exactly (as JSON) until the expiry', async () => {
    const { result, token, expiresAt } = await signed();
    expect(expiresAt.getTime()).toBe(NOW.getTime() + TRIAGE_PREVIEW_TTL_MS);
    const v = verifyPreview(token, input, later(TRIAGE_PREVIEW_TTL_MS));
    expect(v).toEqual({ ok: true, result: JSON.parse(JSON.stringify(result)) });
  });

  it('chip order and surrounding spaces in the input do not matter', async () => {
    const { token } = await signed();
    const same = { ...input, chips: ['COUGH', 'FEVER'] as const, freeText: '  seene mein dard ' };
    expect(verifyPreview(token, { ...same, chips: [...same.chips] }, NOW).ok).toBe(true);
  });

  it.each<[string, Partial<TriageInputBody>]>([
    ['age', { age: 51 }],
    ['chips', { chips: ['FEVER'] }],
    ['free text', { freeText: 'sir dard' }],
    ['no free text', { freeText: undefined }],
    ['duration', { duration: '1–3 days' }],
    ['severity', { severity: 'Severe' }],
  ])('changed input (%s) → INPUT_MISMATCH', async (_n, change) => {
    const { token } = await signed();
    expect(verifyPreview(token, { ...input, ...change }, NOW)).toEqual({
      ok: false,
      reason: 'INPUT_MISMATCH',
    });
  });

  it('changed result inside the token → BAD_SIGNATURE', async () => {
    const { token } = await signed();
    const [body, sig] = token.split('.') as [string, string];
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    payload.result.confidence = 'HIGH';
    payload.result.redFlags = [];
    const forged = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sig}`;
    expect(verifyPreview(forged, input, NOW)).toEqual({ ok: false, reason: 'BAD_SIGNATURE' });
  });

  it('a later expiry written into the token → BAD_SIGNATURE', async () => {
    const { token } = await signed();
    const [body, sig] = token.split('.') as [string, string];
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    payload.exp += 24 * 3600_000;
    const forged = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sig}`;
    expect(verifyPreview(forged, input, NOW).ok).toBe(false);
  });

  it('expired token → EXPIRED', async () => {
    const { token } = await signed();
    expect(verifyPreview(token, input, later(TRIAGE_PREVIEW_TTL_MS + 1))).toEqual({
      ok: false,
      reason: 'EXPIRED',
    });
  });

  it('a token signed with another key → BAD_SIGNATURE', async () => {
    const result = await runTriage(input);
    const { token } = signPreview(input, result, NOW, previewKey('another-secret'));
    expect(verifyPreview(token, input, NOW)).toEqual({ ok: false, reason: 'BAD_SIGNATURE' });
  });

  it.each(['', 'abc', 'a.b.c', '.sig', 'body.', '!!!.???'])('malformed %j → not ok', (t) => {
    expect(verifyPreview(t, input, NOW).ok).toBe(false);
  });

  it('a correctly signed payload of the wrong version → MALFORMED', () => {
    const key = previewKey();
    const body = Buffer.from(JSON.stringify({ v: 2, exp: NOW.getTime() + 1000 })).toString(
      'base64url',
    );
    const sig = createHmac('sha256', key).update(body).digest('base64url');
    expect(verifyPreview(`${body}.${sig}`, input, NOW)).toEqual({ ok: false, reason: 'MALFORMED' });
  });

  it('stableStringify sorts keys and drops undefined; canonicalInput sorts chips', () => {
    expect(stableStringify({ b: 1, a: { d: undefined, c: [2, 1] } })).toBe(
      '{"a":{"c":[2,1]},"b":1}',
    );
    expect(canonicalInput({ ...input, chips: ['COUGH', 'FEVER', 'COUGH'] }).chips).toEqual([
      'COUGH',
      'FEVER',
    ]);
  });
});
