import { describe, expect, it } from 'vitest';
import { triage } from './testHelpers.js';
import { RED_FLAG_KEYS, type RedFlagKey, type TriageInput } from './types.js';

type Case = Partial<TriageInput> | null; // null = not possible (see note)
interface Row {
  flag: RedFlagKey;
  chip: Case;
  en: Case;
  hinglish: Case;
  devanagari: Case;
}

const t = (freeText: string, extra: Partial<TriageInput> = {}): Case => ({ freeText, ...extra });
const S = { severity: 'Severe' } as const;

// One row per §8.5 table row: chip path + text in all three scripts.
const ROWS: Row[] = [
  {
    flag: 'CARDIAC',
    chip: { chips: ['CHEST_PAIN', 'BREATHLESSNESS'] },
    en: t('chest pain and sweating'),
    hinglish: t('seene mein dard, pasina aa raha hai'),
    devanagari: t('छाती में दर्द और पसीना'),
  },
  {
    flag: 'RESPIRATORY',
    chip: { chips: ['BREATHLESSNESS'], ...S },
    en: t("I can't breathe"),
    hinglish: t('saans nahi aa rahi'),
    devanagari: t('साँस नहीं आ रही'),
  },
  {
    flag: 'STROKE',
    chip: { chips: ['WEAKNESS_ONE_SIDE'] },
    en: t('sudden paralysis on one side'),
    hinglish: t('papa ko lakwa maar gaya'),
    devanagari: t('लकवा मार गया'),
  },
  {
    flag: 'UNCONSCIOUS',
    chip: null, // §8.3 has no "unconscious" chip
    en: t('found unconscious at home'),
    hinglish: t('behosh ho gaye'),
    devanagari: t('बेहोश है'),
  },
  {
    flag: 'ACTIVE_SEIZURE',
    chip: { chips: ['SEIZURE'], freeText: 'abhi' }, // "ongoing" has no chip
    en: t('seizure still going on'),
    hinglish: t('daura abhi bhi chal raha hai'),
    devanagari: t('दौरा रुक नहीं रहा'),
  },
  {
    flag: 'SEVERE_BLEEDING',
    chip: { chips: ['BLEEDING'], ...S },
    en: t('heavy bleeding from the leg'),
    hinglish: t('khoon band nahi ho raha'),
    devanagari: t('खून बंद नहीं हो रहा'),
  },
  {
    flag: 'SEVERE_BURN',
    chip: { chips: ['BURN'], ...S },
    en: t('burn on both hands', S),
    hinglish: t('haath jal gaya', S),
    devanagari: t('हाथ जल गया', S),
  },
  {
    flag: 'PREGNANCY_DANGER',
    chip: { chips: ['PREGNANCY', 'BLEEDING'] },
    en: t('pregnant, severe pain in stomach'),
    hinglish: t('pet se hai, tez dard ho raha'),
    devanagari: t('गर्भवती है, खून आ रहा है'),
  },
  {
    flag: 'POISONING',
    chip: { chips: ['POISONING'] },
    en: t('drank poison'),
    hinglish: t('zeher kha liya'),
    devanagari: t('ज़हर खा लिया'),
  },
  {
    flag: 'BITE',
    chip: { chips: ['ANIMAL_BITE'] },
    en: t('snake bite on foot'),
    hinglish: t('saanp ne kata'),
    devanagari: t('साँप ने काटा'),
  },
  {
    flag: 'HEAD_INJURY_SEVERE',
    chip: { chips: ['HEAD_INJURY', 'VOMITING'] },
    en: t('head injury, vomiting twice'),
    hinglish: t('sir pe chot lagi, ulti ho rahi'),
    devanagari: t('सिर में चोट, उल्टी हो रही'),
  },
  {
    flag: 'SELF_HARM',
    chip: { chips: ['SELF_HARM'] },
    en: t('says he wants to kill myself'),
    hinglish: t('khudkushi ki baat kar raha'),
    devanagari: t('आत्महत्या के विचार'),
  },
];

it('the table covers every §8.5 red flag', () => {
  expect(ROWS.map((r) => r.flag)).toEqual([...RED_FLAG_KEYS]);
});

describe.each(ROWS)('$flag', (row) => {
  it.each(['chip', 'en', 'hinglish', 'devanagari'] as const)('fires from %s', async (path) => {
    const c = row[path];
    if (c === null) return; // documented NOT COVERED path
    const r = await triage(c);
    expect(r.redFlags).toContain(row.flag);
    expect(r.suggestedBand).toBe('URGENT');
  });
});

describe('red flag details', () => {
  it('extra chip paths: STROKE from slurred speech, CARDIAC from text signals', async () => {
    expect((await triage({ chips: ['SLURRED_SPEECH'] })).redFlags).toEqual(['STROKE']);
    for (const text of ['left arm pain', 'jaw pain', 'baayen haath mein dard', 'जबड़े में दर्द'])
      expect((await triage({ chips: ['CHEST_PAIN'], freeText: text })).redFlags).toContain(
        'CARDIAC',
      );
    expect((await triage({ freeText: 'muh tedha ho gaya' })).redFlags).toEqual(['STROKE']);
    expect((await triage({ freeText: 'dil mein dard aur pasina' })).redFlags).toContain('CARDIAC');
  });

  it('PREGNANCY_DANGER from seizure chip, Severe severity or severe-pain text', async () => {
    expect((await triage({ chips: ['PREGNANCY', 'SEIZURE'] })).redFlags).toContain(
      'PREGNANCY_DANGER',
    );
    expect((await triage({ chips: ['PREGNANCY'], severity: 'Severe' })).redFlags).toEqual([
      'PREGNANCY_DANGER',
    ]);
    expect((await triage({ chips: ['PREGNANCY'], freeText: 'bahut dard' })).redFlags).toEqual([
      'PREGNANCY_DANGER',
    ]);
  });

  it('HEAD_INJURY_SEVERE from fainting or unconscious', async () => {
    expect((await triage({ chips: ['HEAD_INJURY', 'FAINTING'] })).redFlags).toEqual([
      'HEAD_INJURY_SEVERE',
    ]);
    expect((await triage({ chips: ['HEAD_INJURY'], freeText: 'behosh' })).redFlags).toEqual([
      'UNCONSCIOUS',
      'HEAD_INJURY_SEVERE',
    ]);
  });

  it('reasons are the agreed texts, in §8.5 order', async () => {
    const r = await triage({ chips: ['SELF_HARM', 'POISONING'] });
    expect(r.redFlags).toEqual(['POISONING', 'SELF_HARM']);
    expect(r.reasons).toEqual(['Poisoning', 'Self-harm risk']);
  });

  it('is case-insensitive and folds nukta / chandrabindu spellings', async () => {
    expect((await triage({ freeText: 'CHEST PAIN, SWEATING' })).redFlags).toEqual(['CARDIAC']);
    expect((await triage({ freeText: 'जहर' })).redFlags).toEqual(['POISONING']);
    expect((await triage({ freeText: 'ज़हर' })).redFlags).toEqual(['POISONING']);
    expect((await triage({ freeText: 'सांस नहीं' })).redFlags).toEqual(['RESPIRATORY']);
    expect((await triage({ freeText: 'साँस नहीं' })).redFlags).toEqual(['RESPIRATORY']);
  });

  it('no flags without the second condition', async () => {
    expect((await triage({ chips: ['CHEST_PAIN'] })).redFlags).toEqual([]);
    expect((await triage({ chips: ['SEIZURE'] })).redFlags).toEqual([]);
    expect((await triage({ chips: ['BLEEDING'], severity: 'Moderate' })).redFlags).toEqual([]);
    expect((await triage({ chips: ['BURN'], severity: 'Moderate' })).redFlags).toEqual([]);
    expect((await triage({ chips: ['BREATHLESSNESS'], severity: 'Moderate' })).redFlags).toEqual(
      [],
    );
    expect((await triage({ chips: ['HEAD_INJURY'] })).redFlags).toEqual([]);
    expect((await triage({ chips: ['PREGNANCY'] })).redFlags).toEqual([]);
  });

  it('no false positives on routine text', async () => {
    for (const text of [
      'cough and cold for 2 days',
      'khansi zukam 2 din se',
      'घुटने में दर्द',
      'blood pressure check, sugar test',
    ])
      expect((await triage({ freeText: text })).redFlags, text).toEqual([]);
  });
});
