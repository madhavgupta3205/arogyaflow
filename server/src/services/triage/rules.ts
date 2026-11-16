// PRD §8.6 band rules as data. Evaluated top-down; the first match sets the band and
// `reasons` lists every matching rule of that band. Age modifier applied last.
// Deviations from the PRD wording (agreed in Prompt 3) are marked "Prompt 3".
import type { Band } from '../../models/enums.js';
import { redFlagRuleMatches } from './redFlags.js';
import type { ChipKey, TriageFacts } from './types.js';

export interface BandRule {
  id: string;
  band: Band;
  reason: string;
  when: (f: TriageFacts) => boolean;
}

const has = (f: TriageFacts, ...keys: ChipKey[]) => keys.some((k) => f.symptoms.has(k));

export const BAND_RULES: readonly BandRule[] = [
  // ── URGENT ──
  {
    id: 'CHEST_PAIN_40',
    band: 'URGENT',
    reason: 'Chest pain, age ≥ 40',
    when: (f) => has(f, 'CHEST_PAIN') && f.age >= 40,
  },
  {
    // Prompt 3: Mild or Moderate (Severe is the RESPIRATORY red flag).
    id: 'BREATHLESSNESS',
    band: 'URGENT',
    reason: 'Breathlessness',
    when: (f) => has(f, 'BREATHLESSNESS') && f.severity !== 'Severe',
  },
  {
    // Prompt 3: "Fainting today" = duration <1 day.
    id: 'FAINTING_TODAY',
    band: 'URGENT',
    reason: 'Fainting today',
    when: (f) => has(f, 'FAINTING') && f.duration === '<1 day',
  },
  {
    id: 'SEIZURE',
    band: 'URGENT',
    reason: 'Seizure reported',
    when: (f) => has(f, 'SEIZURE') && !redFlagRuleMatches('ACTIVE_SEIZURE', f),
  },
  {
    id: 'HEAD_INJURY',
    band: 'URGENT',
    reason: 'Head injury',
    when: (f) => has(f, 'HEAD_INJURY') && !redFlagRuleMatches('HEAD_INJURY_SEVERE', f),
  },
  {
    id: 'FEVER_CHILD',
    band: 'URGENT',
    reason: 'Fever in young child',
    when: (f) => has(f, 'FEVER') && f.age < 5,
  },
  {
    // Prompt 3: "> 5 days" = the 4–7 days and >1 week buckets.
    id: 'FEVER_ELDERLY_LONG',
    band: 'URGENT',
    reason: 'Prolonged fever, age ≥ 65',
    when: (f) =>
      has(f, 'FEVER') && (f.duration === '4–7 days' || f.duration === '>1 week') && f.age >= 65,
  },
  {
    id: 'SEVERE',
    band: 'URGENT',
    reason: 'Severe symptoms reported',
    when: (f) => f.severity === 'Severe',
  },
  {
    // "Weakness" is the WEAKNESS text signal (no generic weakness chip in §8.3).
    id: 'DEHYDRATION',
    band: 'URGENT',
    reason: 'Possible dehydration',
    when: (f) =>
      has(f, 'VOMITING', 'DIARRHOEA') && (f.severity === 'Severe' || f.signals.has('WEAKNESS')),
  },
  // ── PRIORITY ──
  {
    // Prompt 3: new row, chest pain under 40 is not ROUTINE.
    id: 'CHEST_PAIN_UNDER_40',
    band: 'PRIORITY',
    reason: 'Chest pain',
    when: (f) => has(f, 'CHEST_PAIN') && f.age < 40,
  },
  {
    // Prompt 3: new row, fainting with a longer duration.
    id: 'FAINTING_EARLIER',
    band: 'PRIORITY',
    reason: 'Fainting reported earlier',
    when: (f) => has(f, 'FAINTING') && f.duration !== '<1 day',
  },
  {
    // Prompt 3: 1–3 days, 4–7 days or >1 week (fever <1 day stays ROUTINE).
    id: 'FEVER',
    band: 'PRIORITY',
    reason: 'Fever',
    when: (f) => has(f, 'FEVER') && f.duration !== '<1 day',
  },
  {
    id: 'INJURY',
    band: 'PRIORITY',
    reason: 'Injury',
    when: (f) =>
      has(f, 'SUSPECTED_FRACTURE', 'INJURY_FALL') || (has(f, 'SWELLING') && has(f, 'INJURY_FALL')),
  },
  {
    id: 'NEURO',
    band: 'PRIORITY',
    reason: 'Neurological symptom',
    when: (f) => has(f, 'DIZZINESS', 'NUMBNESS'),
  },
  {
    id: 'MODERATE',
    band: 'PRIORITY',
    reason: 'Moderate symptoms',
    when: (f) => f.severity === 'Moderate',
  },
  {
    id: 'PREGNANCY',
    band: 'PRIORITY',
    reason: 'Pregnancy-related',
    when: (f) => has(f, 'PREGNANCY') && !redFlagRuleMatches('PREGNANCY_DANGER', f),
  },
];

/** "Everything else" row. */
export const FALLBACK_RULE = {
  id: 'ROUTINE',
  band: 'ROUTINE',
  reason: 'No urgency signs',
} as const;

/** Modifier row: age ≥ 65 → band at least PRIORITY; its reason replaces the others when it raises the band. */
export const AGE_MODIFIER = {
  id: 'AGE_65',
  minAge: 65,
  atLeast: 'PRIORITY',
  reason: 'Age ≥ 65',
} as const;

const RANK: Record<Band, number> = { ROUTINE: 0, PRIORITY: 1, URGENT: 2 };

export interface RulesOutcome {
  band: Band;
  reasons: string[];
  ruleIds: string[];
}

/** Applies §8.6 (only meaningful when there is no red flag). */
export function applyRules(f: TriageFacts, rules: readonly BandRule[] = BAND_RULES): RulesOutcome {
  const matched = rules.filter((r) => r.when(f));
  const first = matched[0];
  let out: RulesOutcome = first
    ? (() => {
        const same = matched.filter((r) => r.band === first.band);
        return {
          band: first.band,
          reasons: [...new Set(same.map((r) => r.reason))],
          ruleIds: same.map((r) => r.id),
        };
      })()
    : { band: FALLBACK_RULE.band, reasons: [FALLBACK_RULE.reason], ruleIds: [FALLBACK_RULE.id] };

  if (f.age >= AGE_MODIFIER.minAge && RANK[out.band] < RANK[AGE_MODIFIER.atLeast]) {
    out = {
      band: AGE_MODIFIER.atLeast,
      reasons: [AGE_MODIFIER.reason],
      ruleIds: [AGE_MODIFIER.id],
    };
  }
  return out;
}
