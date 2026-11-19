// Triage types (PRD §8.2–§8.6, §8.8).
import type { Band } from '../../models/enums.js';
import { CONFIDENCES, LLM_STATUSES } from '../../models/enums.js';

export type { Band };
export type Confidence = (typeof CONFIDENCES)[number];
export type LlmStatus = (typeof LLM_STATUSES)[number];

/** §8.3 canonical chip keys, in the PRD's display order. */
export const CHIP_KEYS = [
  'FEVER',
  'COUGH',
  'COLD_SORE_THROAT',
  'CHEST_PAIN',
  'BREATHLESSNESS',
  'HEADACHE',
  'DIZZINESS',
  'FAINTING',
  'SEIZURE',
  'WEAKNESS_ONE_SIDE',
  'SLURRED_SPEECH',
  'NUMBNESS',
  'STOMACH_PAIN',
  'VOMITING',
  'DIARRHOEA',
  'INJURY_FALL',
  'HEAD_INJURY',
  'JOINT_PAIN',
  'BACK_PAIN',
  'SWELLING',
  'SUSPECTED_FRACTURE',
  'BLEEDING',
  'BURN',
  'SKIN_RASH',
  'URINARY',
  'PREGNANCY',
  'POISONING',
  'ANIMAL_BITE',
  'SELF_HARM',
  'OTHER',
] as const;
export type ChipKey = (typeof CHIP_KEYS)[number];
/** Chips that name a real symptom (OTHER does not, §8.8 "no recognised symptom"). */
export type SymptomKey = Exclude<ChipKey, 'OTHER'>;

/** §8.5 red flag keys, in table order. */
export const RED_FLAG_KEYS = [
  'CARDIAC',
  'RESPIRATORY',
  'STROKE',
  'UNCONSCIOUS',
  'ACTIVE_SEIZURE',
  'SEVERE_BLEEDING',
  'SEVERE_BURN',
  'PREGNANCY_DANGER',
  'POISONING',
  'BITE',
  'HEAD_INJURY_SEVERE',
  'SELF_HARM',
] as const;
export type RedFlagKey = (typeof RED_FLAG_KEYS)[number];

/**
 * Text-only modifiers that are not chips but complete a §8.5 / §8.6 rule
 * (e.g. "pasina" for CARDIAC, "abhi" for ACTIVE_SEIZURE, "kamzori" for dehydration).
 */
export const SIGNAL_KEYS = [
  'SWEATING',
  'LEFT_ARM_PAIN',
  'JAW_PAIN',
  'ONGOING',
  'WEAKNESS',
  'SEVERE_PAIN',
] as const;
export type SignalKey = (typeof SIGNAL_KEYS)[number];

/** §8.2 values (en dash, as stored by the seed). */
export const DURATIONS = ['<1 day', '1–3 days', '4–7 days', '>1 week'] as const;
export type Duration = (typeof DURATIONS)[number];
export const SEVERITIES = ['Mild', 'Moderate', 'Severe'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface TriageInput {
  age: number;
  chips: ChipKey[];
  freeText?: string;
  duration: Duration;
  severity: Severity;
}

/** Everything rules and red flags look at, after the §8.4 merge. */
export interface TriageFacts {
  symptoms: ReadonlySet<ChipKey>;
  signals: ReadonlySet<SignalKey>;
  /** Red flags raised directly by a phrase (e.g. "behosh"), before compound rules. */
  directRedFlags: ReadonlySet<RedFlagKey>;
  age: number;
  duration: Duration;
  severity: Severity;
}

/** The §8.7 LLM output after zod validation; there is no `band` field (§8.4). */
export interface LlmExtraction {
  symptoms: string[];
  duration_days: number | null;
  severity: string | null;
  red_flags: string[];
  language: string | null;
  summary_en: string;
}

export type LlmOutcome =
  | { status: 'OK'; data: LlmExtraction; raw: unknown }
  | { status: 'FAILED'; raw?: unknown }
  | { status: 'SKIPPED' };

export interface LlmExtractOptions {
  /** Aborted when `llmTimeoutMs` runs out, so a slow request is cancelled (§8.10). */
  signal?: AbortSignal;
}

export type LlmExtractor = (freeText: string, opts?: LlmExtractOptions) => Promise<LlmOutcome>;

/** Suggestion returned to the Staff Desk; matches the Visit triage subdoc (§16, §8.9). */
export interface TriageResult {
  chips: ChipKey[];
  freeText?: string;
  duration: Duration;
  severity: Severity;
  symptoms: ChipKey[];
  redFlags: RedFlagKey[];
  reasons: string[];
  suggestedBand: Band;
  confidence: Confidence;
  llmStatus: LlmStatus;
  llmRaw?: unknown;
  summaryEn?: string;
  ms: number;
}
