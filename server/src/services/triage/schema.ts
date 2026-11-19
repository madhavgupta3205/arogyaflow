// §8.2 triage inputs (the route body in Prompt 4 reuses this).
import { z } from 'zod';
import { CHIP_KEYS, DURATIONS, SEVERITIES } from './types.js';

export const triageInputSchema = z
  .object({
    age: z.number().int().min(0).max(120),
    chips: z.array(z.enum(CHIP_KEYS)).default([]),
    freeText: z.string().trim().max(500).optional(),
    duration: z.enum(DURATIONS),
    severity: z.enum(SEVERITIES),
  })
  .refine((v) => v.chips.length > 0 || (v.freeText ?? '').length > 0, {
    message: 'At least one symptom chip or free text is required',
    path: ['chips'],
  });

export type TriageInputBody = z.infer<typeof triageInputSchema>;

/** §8.7: `summary_en` is at most 20 words; a longer one is cut (the result stays OK). */
export const SUMMARY_MAX_WORDS = 20;
export function capWords(text: string, max: number = SUMMARY_MAX_WORDS): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length <= max ? words.join(' ') : words.slice(0, max).join(' ');
}

/**
 * §8.7 LLM output shape. Unknown keys are dropped (zod strips them); a severity or
 * language outside its enum is discarded (null). Unknown symptom / red-flag keys are
 * dropped later, in the merge. Anything else malformed → the LLM result is ignored
 * (`llmStatus = FAILED`, §8.4 step 3).
 */
export const LLM_SEVERITIES = ['mild', 'moderate', 'severe', 'unknown'] as const;
export const LLM_LANGUAGES = ['en', 'hi', 'hinglish', 'pa', 'other'] as const;
export const llmExtractionSchema = z.object({
  symptoms: z.array(z.string()),
  duration_days: z.number().nonnegative().nullable(),
  severity: z.enum(LLM_SEVERITIES).nullable().catch(null),
  red_flags: z.array(z.string()),
  language: z.enum(LLM_LANGUAGES).nullable().catch(null),
  summary_en: z.string().transform((v) => capWords(v)),
});
