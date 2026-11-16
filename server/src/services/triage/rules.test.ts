import { describe, expect, it } from 'vitest';
import type { Band } from '../../models/enums.js';
import { applyRules, BAND_RULES } from './rules.js';
import { facts, triage } from './testHelpers.js';
import type { TriageInput } from './types.js';

interface Row {
  rule: string;
  name: string;
  input: Partial<TriageInput>;
  band: Band;
  reasons: string[];
}

// Each §8.6 row (plus the agreed Prompt 3 rows), through the full pipeline.
// prettier-ignore
const ROWS: Row[] = [
  // URGENT
  { rule: 'CHEST_PAIN_40', name: 'chest pain at 40', input: { chips: ['CHEST_PAIN'], age: 40 }, band: 'URGENT', reasons: ['Chest pain, age ≥ 40'] },
  { rule: 'BREATHLESSNESS', name: 'breathless, Mild', input: { chips: ['BREATHLESSNESS'] }, band: 'URGENT', reasons: ['Breathlessness'] },
  { rule: 'BREATHLESSNESS', name: 'breathless, Moderate', input: { chips: ['BREATHLESSNESS'], severity: 'Moderate' }, band: 'URGENT', reasons: ['Breathlessness'] },
  { rule: 'FAINTING_TODAY', name: 'fainting <1 day', input: { chips: ['FAINTING'], duration: '<1 day' }, band: 'URGENT', reasons: ['Fainting today'] },
  { rule: 'SEIZURE', name: 'seizure, not ongoing', input: { chips: ['SEIZURE'] }, band: 'URGENT', reasons: ['Seizure reported'] },
  { rule: 'HEAD_INJURY', name: 'head injury alone', input: { chips: ['HEAD_INJURY'] }, band: 'URGENT', reasons: ['Head injury'] },
  { rule: 'FEVER_CHILD', name: 'fever at age 4', input: { chips: ['FEVER'], age: 4, duration: '<1 day' }, band: 'URGENT', reasons: ['Fever in young child'] },
  { rule: 'FEVER_ELDERLY_LONG', name: 'fever 4–7 days at 70', input: { chips: ['FEVER'], age: 70, duration: '4–7 days' }, band: 'URGENT', reasons: ['Prolonged fever, age ≥ 65'] },
  { rule: 'FEVER_ELDERLY_LONG', name: 'fever >1 week at 65', input: { chips: ['FEVER'], age: 65, duration: '>1 week' }, band: 'URGENT', reasons: ['Prolonged fever, age ≥ 65'] },
  { rule: 'SEVERE', name: 'headache, Severe', input: { chips: ['HEADACHE'], severity: 'Severe' }, band: 'URGENT', reasons: ['Severe symptoms reported'] },
  { rule: 'DEHYDRATION', name: 'vomiting + kamzori', input: { chips: ['VOMITING'], freeText: 'kamzori' }, band: 'URGENT', reasons: ['Possible dehydration'] },
  { rule: 'DEHYDRATION', name: 'diarrhoea + weakness (text only)', input: { freeText: 'loose motions and weakness' }, band: 'URGENT', reasons: ['Possible dehydration'] },
  { rule: 'DEHYDRATION', name: 'vomiting + Severe lists both reasons', input: { chips: ['VOMITING'], severity: 'Severe' }, band: 'URGENT', reasons: ['Severe symptoms reported', 'Possible dehydration'] },
  // PRIORITY
  { rule: 'CHEST_PAIN_UNDER_40', name: 'chest pain at 39', input: { chips: ['CHEST_PAIN'], age: 39 }, band: 'PRIORITY', reasons: ['Chest pain'] },
  { rule: 'FAINTING_EARLIER', name: 'fainting 1–3 days', input: { chips: ['FAINTING'], duration: '1–3 days' }, band: 'PRIORITY', reasons: ['Fainting reported earlier'] },
  { rule: 'FEVER', name: 'fever 1–3 days', input: { chips: ['FEVER'], duration: '1–3 days' }, band: 'PRIORITY', reasons: ['Fever'] },
  { rule: 'FEVER', name: 'fever 4–7 days', input: { chips: ['FEVER'], duration: '4–7 days' }, band: 'PRIORITY', reasons: ['Fever'] },
  { rule: 'FEVER', name: 'fever >1 week', input: { chips: ['FEVER'], duration: '>1 week' }, band: 'PRIORITY', reasons: ['Fever'] },
  { rule: 'INJURY', name: 'suspected fracture', input: { chips: ['SUSPECTED_FRACTURE'] }, band: 'PRIORITY', reasons: ['Injury'] },
  { rule: 'INJURY', name: 'injury/fall', input: { chips: ['INJURY_FALL'] }, band: 'PRIORITY', reasons: ['Injury'] },
  { rule: 'INJURY', name: 'swelling after injury', input: { chips: ['SWELLING', 'INJURY_FALL'] }, band: 'PRIORITY', reasons: ['Injury'] },
  { rule: 'NEURO', name: 'dizziness', input: { chips: ['DIZZINESS'] }, band: 'PRIORITY', reasons: ['Neurological symptom'] },
  { rule: 'NEURO', name: 'numbness', input: { chips: ['NUMBNESS'] }, band: 'PRIORITY', reasons: ['Neurological symptom'] },
  { rule: 'MODERATE', name: 'cough, Moderate', input: { chips: ['COUGH'], severity: 'Moderate' }, band: 'PRIORITY', reasons: ['Moderate symptoms'] },
  { rule: 'PREGNANCY', name: 'pregnancy, no danger signs', input: { chips: ['PREGNANCY'] }, band: 'PRIORITY', reasons: ['Pregnancy-related'] },
  // ROUTINE
  { rule: 'ROUTINE', name: 'cough, Mild', input: { chips: ['COUGH'] }, band: 'ROUTINE', reasons: ['No urgency signs'] },
  { rule: 'ROUTINE', name: 'cold/sore throat', input: { chips: ['COLD_SORE_THROAT'] }, band: 'ROUTINE', reasons: ['No urgency signs'] },
  { rule: 'ROUTINE', name: 'chronic joint pain', input: { chips: ['JOINT_PAIN'], duration: '>1 week' }, band: 'ROUTINE', reasons: ['No urgency signs'] },
  { rule: 'ROUTINE', name: 'skin rash', input: { chips: ['SKIN_RASH'] }, band: 'ROUTINE', reasons: ['No urgency signs'] },
  // Modifier
  { rule: 'AGE_65', name: 'cough at 65 raised to PRIORITY', input: { chips: ['COUGH'], age: 65 }, band: 'PRIORITY', reasons: ['Age ≥ 65'] },
];

it('every rule in rules.ts has at least one table row', () => {
  const covered = new Set(ROWS.map((r) => r.rule));
  for (const r of [...BAND_RULES.map((x) => x.id), 'ROUTINE', 'AGE_65'])
    expect(covered.has(r), r).toBe(true);
});

describe('§8.6 band rules', () => {
  it.each(ROWS)('$rule: $name → $band', async ({ input, band, reasons }) => {
    const r = await triage(input);
    expect(r.redFlags).toEqual([]);
    expect(r.suggestedBand).toBe(band);
    expect(r.reasons).toEqual(reasons);
  });
});

describe('negative neighbours', () => {
  it.each<[string, Partial<TriageInput>, Band, string[]]>([
    [
      'fever at age 5, <1 day → ROUTINE',
      { chips: ['FEVER'], age: 5, duration: '<1 day' },
      'ROUTINE',
      ['No urgency signs'],
    ],
    [
      'fever 1–3 days at 70 → PRIORITY, no age reason',
      { chips: ['FEVER'], age: 70, duration: '1–3 days' },
      'PRIORITY',
      ['Fever'],
    ],
    [
      'fever <1 day at 30 → ROUTINE',
      { chips: ['FEVER'], duration: '<1 day' },
      'ROUTINE',
      ['No urgency signs'],
    ],
    ['vomiting Mild → ROUTINE', { chips: ['VOMITING'] }, 'ROUTINE', ['No urgency signs']],
    ['swelling alone → ROUTINE', { chips: ['SWELLING'] }, 'ROUTINE', ['No urgency signs']],
    ['cough at 64 → ROUTINE', { chips: ['COUGH'], age: 64 }, 'ROUTINE', ['No urgency signs']],
    [
      'URGENT at 70 keeps its reason, no age reason',
      { chips: ['HEADACHE'], age: 70, severity: 'Severe' },
      'URGENT',
      ['Severe symptoms reported'],
    ],
  ])('%s', async (_name, input, band, reasons) => {
    const r = await triage(input);
    expect(r.suggestedBand).toBe(band);
    expect(r.reasons).toEqual(reasons);
  });

  it.each<[string, Partial<TriageInput>, string]>([
    [
      'breathless Severe → RESPIRATORY',
      { chips: ['BREATHLESSNESS'], severity: 'Severe' },
      'RESPIRATORY',
    ],
    [
      'seizure + "abhi" → ACTIVE_SEIZURE',
      { chips: ['SEIZURE'], freeText: 'abhi' },
      'ACTIVE_SEIZURE',
    ],
    [
      'head injury + vomiting → HEAD_INJURY_SEVERE',
      { chips: ['HEAD_INJURY', 'VOMITING'] },
      'HEAD_INJURY_SEVERE',
    ],
    [
      'pregnancy + bleeding → PREGNANCY_DANGER',
      { chips: ['PREGNANCY', 'BLEEDING'] },
      'PREGNANCY_DANGER',
    ],
  ])('%s, rules skipped', async (_name, input, flag) => {
    const r = await triage(input);
    expect(r.redFlags).toEqual([flag]);
    expect(r.suggestedBand).toBe('URGENT');
    expect(r.reasons).not.toContain('Seizure reported');
    expect(r.reasons).not.toContain('Head injury');
    expect(r.reasons).not.toContain('Pregnancy-related');
  });
});

describe('ordering', () => {
  it('first match sets the band; reasons list every match in that band only', () => {
    const r = applyRules(
      facts({ symptoms: ['CHEST_PAIN', 'FEVER', 'DIZZINESS'], age: 45, severity: 'Moderate' }),
    );
    expect(r.band).toBe('URGENT');
    expect(r.reasons).toEqual(['Chest pain, age ≥ 40']);
  });

  it('several PRIORITY matches are all listed, in table order', () => {
    const r = applyRules(facts({ symptoms: ['FEVER', 'DIZZINESS'], severity: 'Moderate' }));
    expect(r).toMatchObject({
      band: 'PRIORITY',
      reasons: ['Fever', 'Neurological symptom', 'Moderate symptoms'],
    });
  });

  it('old fainting does not shadow URGENT rules (row sits at top of PRIORITY)', () => {
    const r = applyRules(
      facts({ symptoms: ['FAINTING'], duration: '4–7 days', severity: 'Severe' }),
    );
    expect(r).toMatchObject({ band: 'URGENT', reasons: ['Severe symptoms reported'] });
  });

  it('chest pain under 40 with Severe is URGENT', () => {
    const r = applyRules(facts({ symptoms: ['CHEST_PAIN'], age: 25, severity: 'Severe' }));
    expect(r.band).toBe('URGENT');
  });
});
