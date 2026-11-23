import { getTriageExtractor } from './llm.js';
import { signPreview } from './previewToken.js';
import type { TriageInputBody } from './schema.js';
import { runTriage } from './triageService.js';
import type { LlmExtractor, TriageResult } from './types.js';

export interface TriagePreview extends TriageResult {
  previewToken: string;
  previewExpiresAt: string;
}

/**
 * §17.3 POST /triage/preview: the §8.4 pipeline plus the signed token (Prompt 9).
 * Shared by the route and the demo bots (§19), so a simulated patient goes through
 * the same triage and the same token check as a real one.
 * `llm: false` = rules only (demo "Use real triage" off); default = the server's extractor.
 */
export async function previewTriage(
  input: TriageInputBody,
  now: Date,
  opts: { llm?: boolean; extractor?: LlmExtractor | undefined } = {},
): Promise<TriagePreview> {
  const extractor =
    opts.llm === false ? undefined : 'extractor' in opts ? opts.extractor : getTriageExtractor();
  const result = await runTriage(input, { llmExtract: extractor });
  const { token, expiresAt } = signPreview(input, result, now);
  return { ...result, previewToken: token, previewExpiresAt: expiresAt.toISOString() };
}
