// PRD §8.5 red flags as data. Each flag fires if a direct phrase raised it
// (keywords.ts DIRECT_RED_FLAG_KEYWORDS) or its compound rule matches the merged facts.
import { RED_FLAG_KEYS, type RedFlagKey, type TriageFacts } from './types.js';

export interface RedFlagRule {
  key: RedFlagKey;
  /** Shown on the Staff Desk red banner (§8.9). */
  reason: string;
  when: (f: TriageFacts) => boolean;
}

const has = (f: TriageFacts, ...keys: Parameters<TriageFacts['symptoms']['has']>[0][]) =>
  keys.some((k) => f.symptoms.has(k));

export const RED_FLAG_RULES: readonly RedFlagRule[] = [
  {
    key: 'CARDIAC',
    reason: 'Chest pain with warning signs',
    when: (f) =>
      has(f, 'CHEST_PAIN') &&
      (has(f, 'BREATHLESSNESS') ||
        f.signals.has('SWEATING') ||
        f.signals.has('LEFT_ARM_PAIN') ||
        f.signals.has('JAW_PAIN')),
  },
  {
    key: 'RESPIRATORY',
    reason: 'Severe breathing difficulty',
    when: (f) => has(f, 'BREATHLESSNESS') && f.severity === 'Severe',
  },
  {
    key: 'STROKE',
    reason: 'Possible stroke signs',
    when: (f) => has(f, 'WEAKNESS_ONE_SIDE', 'SLURRED_SPEECH'),
  },
  {
    key: 'UNCONSCIOUS',
    reason: 'Unconscious / not responding',
    when: () => false, // text only; §8.3 has no chip for it
  },
  {
    key: 'ACTIVE_SEIZURE',
    reason: 'Ongoing seizure',
    when: (f) => has(f, 'SEIZURE') && f.signals.has('ONGOING'),
  },
  {
    key: 'SEVERE_BLEEDING',
    reason: 'Severe bleeding',
    when: (f) => has(f, 'BLEEDING') && f.severity === 'Severe',
  },
  {
    key: 'SEVERE_BURN',
    reason: 'Severe burn',
    when: (f) => has(f, 'BURN') && f.severity === 'Severe',
  },
  {
    key: 'PREGNANCY_DANGER',
    reason: 'Pregnancy with danger signs',
    when: (f) =>
      has(f, 'PREGNANCY') &&
      (has(f, 'BLEEDING', 'SEIZURE') || f.severity === 'Severe' || f.signals.has('SEVERE_PAIN')),
  },
  { key: 'POISONING', reason: 'Poisoning', when: (f) => has(f, 'POISONING') },
  { key: 'BITE', reason: 'Animal / snake bite', when: (f) => has(f, 'ANIMAL_BITE') },
  {
    key: 'HEAD_INJURY_SEVERE',
    reason: 'Head injury with severe signs',
    when: (f) =>
      has(f, 'HEAD_INJURY') &&
      (has(f, 'VOMITING', 'FAINTING') || f.directRedFlags.has('UNCONSCIOUS')),
  },
  { key: 'SELF_HARM', reason: 'Self-harm risk', when: (f) => has(f, 'SELF_HARM') },
];

const RULE_BY_KEY = new Map(RED_FLAG_RULES.map((r) => [r.key, r]));

export function redFlagReason(key: RedFlagKey): string {
  return RULE_BY_KEY.get(key)?.reason ?? key;
}

/** True if this flag's compound rule (not a direct phrase) matches. Used by rules.ts guards. */
export function redFlagRuleMatches(key: RedFlagKey, f: TriageFacts): boolean {
  return RULE_BY_KEY.get(key)?.when(f) ?? false;
}

/** All red flags for the merged facts (+ any extra, e.g. from the LLM), in §8.5 order. */
export function detectRedFlags(f: TriageFacts, extra: Iterable<RedFlagKey> = []): RedFlagKey[] {
  const found = new Set<RedFlagKey>([...f.directRedFlags, ...extra]);
  for (const r of RED_FLAG_RULES) if (r.when(f)) found.add(r.key);
  return RED_FLAG_KEYS.filter((k) => found.has(k));
}
