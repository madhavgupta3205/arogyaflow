import { describe, expect, it } from 'vitest';
import { keywordCheck, normalize, SYMPTOM_KEYWORDS, warmUpKeywords } from './keywords.js';
import { CHIP_KEYS, type SymptomKey } from './types.js';

describe('normalize', () => {
  it('lower-cases, strips nukta, folds chandrabindu, collapses spaces', () => {
    expect(normalize('  Chest   PAIN ')).toBe('chest pain');
    expect(normalize('ज़हर')).toBe('जहर');
    expect(normalize('साँस')).toBe('सांस');
    expect(normalize('कमज़ोरी')).toBe('कमजोरी');
    expect(normalize('self-harm')).toBe('self harm');
  });
});

it('every chip except OTHER has keywords', () => {
  expect(Object.keys(SYMPTOM_KEYWORDS).sort()).toEqual(
    CHIP_KEYS.filter((k) => k !== 'OTHER').sort(),
  );
});

// Variants requested in Prompt 3 (A3) plus one per script for the rule-relevant chips.
const SYMPTOM_PHRASES: [string, SymptomKey][] = [
  ['chhati mein dard', 'CHEST_PAIN'],
  ['seene mein dard', 'CHEST_PAIN'],
  ['seene me dard', 'CHEST_PAIN'],
  ['dil mein dard', 'CHEST_PAIN'],
  ['सीने में दर्द', 'CHEST_PAIN'],
  ['saans phoolna', 'BREATHLESSNESS'],
  ['saans phool rahi hai', 'BREATHLESSNESS'],
  ['saans lene mein dikkat', 'BREATHLESSNESS'],
  ['sans lene me dikkat', 'BREATHLESSNESS'],
  ['short of breath', 'BREATHLESSNESS'],
  ['साँस फूलना', 'BREATHLESSNESS'],
  ['daura pada', 'SEIZURE'],
  ['mirgi', 'SEIZURE'],
  ['jhatke aa rahe', 'SEIZURE'],
  ['had a seizure', 'SEIZURE'],
  ['मिर्गी', 'SEIZURE'],
  ['bukhar hai', 'FEVER'],
  ['taap hai', 'FEVER'],
  ['high fever', 'FEVER'],
  ['बुखार', 'FEVER'],
  ['fainted in the morning', 'FAINTING'],
  ['chakkar aake gir gaya', 'FAINTING'],
  ['vomiting', 'VOMITING'],
  ['ulti', 'VOMITING'],
  ['उल्टी', 'VOMITING'],
  ['loose motions', 'DIARRHOEA'],
  ['दस्त', 'DIARRHOEA'],
  ['head injury', 'HEAD_INJURY'],
  ['sar pe chot', 'HEAD_INJURY'],
  ['सिर में चोट', 'HEAD_INJURY'],
  ['haddi toot gayi', 'SUSPECTED_FRACTURE'],
  ['fell from stairs', 'INJURY_FALL'],
  ['chakkar aate hain', 'DIZZINESS'],
  ['jhunjhuni', 'NUMBNESS'],
  ['pregnant', 'PREGNANCY'],
  ['गर्भवती', 'PREGNANCY'],
];

describe('symptom keywords', () => {
  it.each(SYMPTOM_PHRASES)('"%s" → %s', (text, key) => {
    expect(keywordCheck(text).keywordSymptoms).toContain(key);
  });

  it('matches whole words only', () => {
    expect(keywordCheck('distance').keywordSymptoms).not.toContain('DIARRHOEA'); // "dast"
    expect(keywordCheck('still').keywordSymptoms).toEqual([]);
    expect(keywordCheck('burning urination').keywordSymptoms).toEqual(['URINARY']);
  });
});

describe('signals', () => {
  it.each([
    ['weakness', 'WEAKNESS'],
    ['kamzori', 'WEAKNESS'],
    ['कमज़ोरी', 'WEAKNESS'],
    ['chakkar aur kamzori', 'WEAKNESS'],
    ['severe pain', 'SEVERE_PAIN'],
    ['tez dard', 'SEVERE_PAIN'],
    ['तेज़ दर्द', 'SEVERE_PAIN'],
    ['bahut dard', 'SEVERE_PAIN'],
    ['pasina', 'SWEATING'],
    ['पसीना', 'SWEATING'],
    ['रुक नहीं रहा', 'ONGOING'],
  ] as const)('"%s" → %s', (text, key) => {
    expect(keywordCheck(text).signals).toContain(key);
  });
});

it('empty text gives nothing', () => {
  expect(keywordCheck(undefined)).toEqual({
    keywordSymptoms: [],
    signals: [],
    keywordRedFlags: [],
  });
  expect(keywordCheck('   ').keywordSymptoms).toEqual([]);
});

describe('warmUpKeywords (§8.10)', () => {
  it('after the warm-up, a first-time English and Hindi check each take < 50 ms', () => {
    warmUpKeywords();
    for (const text of ['seene mein dard aur pasina', 'सीने में दर्द और पसीना', 'chest pain']) {
      const t0 = performance.now();
      keywordCheck(text);
      expect(performance.now() - t0).toBeLessThan(50);
    }
  });
});
