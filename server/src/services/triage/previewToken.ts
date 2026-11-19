// Prompt 9 (approved): a server-signed triage preview. POST /triage/preview signs the
// exact input and the full result; POST /visits (and /visits/emergency) must send the
// token back when llmStatus is OK. The server checks the signature, the expiry and that
// the input is the same, then stores ITS signed result, so a client can't alter the
// LLM-derived symptoms, red flags, confidence, reasons or summary. The LLM isn't re-run.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';
import type { TriageInputBody } from './schema.js';
import type { TriageResult } from './types.js';

/** A preview is valid this long (security setting, not a §18 tunable; approved). */
export const TRIAGE_PREVIEW_TTL_MS = 15 * 60_000;
const VERSION = 1;

/** Domain-separated key derived from JWT_SECRET, so preview tokens and JWTs never mix. */
export function previewKey(secret: string = env.JWT_SECRET): Buffer {
  return createHmac('sha256', secret).update('arogya-triage-preview-v1').digest();
}
const DEFAULT_KEY = previewKey();

/** JSON with object keys sorted (arrays keep their order); `undefined` fields dropped. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = sortKeys(x);
    }
    return out;
  }
  return v;
}

/** The §8.2 input as it is signed and compared: chips de-duplicated and sorted, text trimmed. */
export function canonicalInput(input: TriageInputBody) {
  const freeText = input.freeText?.trim() || undefined;
  return {
    age: input.age,
    chips: [...new Set(input.chips)].sort(),
    ...(freeText ? { freeText } : {}),
    duration: input.duration,
    severity: input.severity,
  };
}

interface Payload {
  v: number;
  exp: number;
  input: ReturnType<typeof canonicalInput>;
  result: unknown;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const sign = (body: string, key: Buffer) => createHmac('sha256', key).update(body).digest();

export function signPreview(
  input: TriageInputBody,
  result: TriageResult,
  now: Date,
  key: Buffer = DEFAULT_KEY,
): { token: string; expiresAt: Date } {
  const exp = now.getTime() + TRIAGE_PREVIEW_TTL_MS;
  // Round-trip through JSON so the signed result is exactly what the client receives.
  const payload: Payload = {
    v: VERSION,
    exp,
    input: canonicalInput(input),
    result: JSON.parse(JSON.stringify(result)) as unknown,
  };
  const body = b64url(JSON.stringify(payload));
  return { token: `${body}.${b64url(sign(body, key))}`, expiresAt: new Date(exp) };
}

export type PreviewFailure = 'MALFORMED' | 'BAD_SIGNATURE' | 'EXPIRED' | 'INPUT_MISMATCH';
export type PreviewCheck = { ok: true; result: unknown } | { ok: false; reason: PreviewFailure };

/**
 * Checks the signature (constant time), the version, the expiry and that `input` is the
 * signed input. Returns the signed result (still to be shape-checked by the caller).
 */
export function verifyPreview(
  token: string,
  input: TriageInputBody,
  now: Date,
  key: Buffer = DEFAULT_KEY,
): PreviewCheck {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'MALFORMED' };
  const [body, sig] = parts as [string, string];
  const given = Buffer.from(sig, 'base64url');
  const expected = sign(body, key);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: 'BAD_SIGNATURE' };
  }
  let payload: Payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Payload;
  } catch {
    return { ok: false, reason: 'MALFORMED' };
  }
  if (payload?.v !== VERSION || typeof payload.exp !== 'number') {
    return { ok: false, reason: 'MALFORMED' };
  }
  if (now.getTime() > payload.exp) return { ok: false, reason: 'EXPIRED' };
  if (stableStringify(payload.input) !== stableStringify(canonicalInput(input))) {
    return { ok: false, reason: 'INPUT_MISMATCH' };
  }
  return { ok: true, result: payload.result };
}
