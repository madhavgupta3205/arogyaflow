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
