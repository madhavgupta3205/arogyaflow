// PRD §19.3 / §24: symptom templates for demo mode and testing (English, Hinglish,
// Hindi), each tagged with the band the §8.6 rules give it (rules only, no LLM) and
// whether it raises a §8.5 red flag. `templates.test.ts` runs every template through
// `runTriage` at both ends of its age range, so the tags can't drift from the rules.
import type { Band, DeptCode } from '../../models/enums.js';
import type { ChipKey, Duration, Severity } from '../triage/types.js';

export type TemplateLang = 'en' | 'hinglish' | 'hi';

export interface SymptomTemplate {
  id: string;
  lang: TemplateLang;
  text: string;
  /** What the desk would tick for this complaint (§8.3). */
  chips: ChipKey[];
  duration: Duration;
  severity: Severity;
  /** Ages the band holds for (the §8.6 age rows). */
  ages: [number, number];
  dept: DeptCode;
  band: Band;
  redFlag: boolean;
}

type Row = [
  id: string,
  text: string,
  chips: ChipKey[],
  duration: Duration,
  severity: Severity,
  ages: [number, number],
  dept: DeptCode,
  band: Band,
  redFlag?: boolean,
];

const ADULT: [number, number] = [18, 60];
const OLDER: [number, number] = [45, 62];
const RF: [number, number] = [40, 70];

// prettier-ignore
const EN: Row[] = [
  ['en-r-m1', 'cough and runny nose since yesterday, mild sore throat', ['COUGH', 'COLD_SORE_THROAT'], '1–3 days', 'Mild', ADULT, 'M', 'ROUTINE'],
  ['en-r-m2', 'burning while passing urine for two days', ['URINARY'], '1–3 days', 'Mild', ADULT, 'M', 'ROUTINE'],
  ['en-r-o1', 'lower back pain after lifting a bucket', ['BACK_PAIN'], '>1 week', 'Mild', ADULT, 'O', 'ROUTINE'],
  ['en-r-o2', 'knee pain when climbing stairs for a month', ['JOINT_PAIN'], '>1 week', 'Mild', ADULT, 'O', 'ROUTINE'],
  ['en-r-n1', 'mild headache in the evenings after work', ['HEADACHE'], '4–7 days', 'Mild', ADULT, 'N', 'ROUTINE'],
  ['en-r-n2', 'headache behind the eyes when reading', ['HEADACHE'], '>1 week', 'Mild', ADULT, 'N', 'ROUTINE'],
  ['en-p-m1', 'fever for three days with body ache', ['FEVER'], '1–3 days', 'Moderate', ADULT, 'M', 'PRIORITY'],
  ['en-p-m2', 'loose motions since two days, feeling tired', ['DIARRHOEA'], '1–3 days', 'Moderate', ADULT, 'M', 'PRIORITY'],
  ['en-p-o1', 'fell from the stairs, ankle is swollen', ['INJURY_FALL', 'SWELLING'], '<1 day', 'Moderate', ADULT, 'O', 'PRIORITY'],
  ['en-p-o2', 'wrist pain after a fall on the road', ['INJURY_FALL', 'SUSPECTED_FRACTURE'], '<1 day', 'Moderate', ADULT, 'O', 'PRIORITY'],
  ['en-p-n1', 'feeling dizzy when I stand up', ['DIZZINESS'], '4–7 days', 'Mild', ADULT, 'N', 'PRIORITY'],
  ['en-p-n2', 'tingling in both feet for weeks', ['NUMBNESS'], '>1 week', 'Mild', ADULT, 'N', 'PRIORITY'],
  ['en-u-m1', 'breathless while walking, getting worse', ['BREATHLESSNESS'], '1–3 days', 'Moderate', ADULT, 'M', 'URGENT'],
  ['en-u-m2', 'chest pain on and off since morning', ['CHEST_PAIN'], '<1 day', 'Moderate', OLDER, 'M', 'URGENT'],
  ['en-u-o1', 'hit my head on the door, headache since then', ['HEAD_INJURY', 'HEADACHE'], '<1 day', 'Moderate', ADULT, 'O', 'URGENT'],
  ['en-u-o2', 'severe pain in the leg after a road accident', ['INJURY_FALL'], '<1 day', 'Severe', ADULT, 'O', 'URGENT'],
  ['en-u-n1', 'had a seizure at home this morning, awake and talking now', ['SEIZURE'], '<1 day', 'Moderate', ADULT, 'N', 'URGENT'],
  ['en-u-n2', 'fainted at the bus stop today', ['FAINTING'], '<1 day', 'Moderate', ADULT, 'N', 'URGENT'],
  ['en-x-m1', 'chest pain with sweating and pain in the left arm', ['CHEST_PAIN'], '<1 day', 'Severe', RF, 'M', 'URGENT', true],
  ['en-x-o1', 'deep cut on the hand, heavy bleeding', ['BLEEDING', 'INJURY_FALL'], '<1 day', 'Severe', ADULT, 'O', 'URGENT', true],
];

// prettier-ignore
const HINGLISH: Row[] = [
  ['hg-r-m1', 'khansi aur zukam 2 din se', ['COUGH', 'COLD_SORE_THROAT'], '1–3 days', 'Mild', ADULT, 'M', 'ROUTINE'],
  ['hg-r-m2', 'peshab mein jalan ho rahi hai', ['URINARY'], '1–3 days', 'Mild', ADULT, 'M', 'ROUTINE'],
  ['hg-r-o1', 'kamar dard rehta hai, halka sa', ['BACK_PAIN'], '>1 week', 'Mild', ADULT, 'O', 'ROUTINE'],
  ['hg-r-o2', 'ghutno mein dard, seedhi chadhne mein', ['JOINT_PAIN'], '>1 week', 'Mild', ADULT, 'O', 'ROUTINE'],
  ['hg-r-n1', 'sir dard shaam ko hota hai', ['HEADACHE'], '4–7 days', 'Mild', ADULT, 'N', 'ROUTINE'],
  ['hg-r-n2', 'sar mein dard rehta hai padhai ke baad', ['HEADACHE'], '>1 week', 'Mild', ADULT, 'N', 'ROUTINE'],
  ['hg-p-m1', 'bukhar 3 din se, body pain', ['FEVER'], '1–3 days', 'Moderate', ADULT, 'M', 'PRIORITY'],
  ['hg-p-m2', 'dast ho rahe hain 2 din se', ['DIARRHOEA'], '1–3 days', 'Moderate', ADULT, 'M', 'PRIORITY'],
  ['hg-p-o1', 'seedhi se gir gaya, pair mein sujan', ['INJURY_FALL', 'SWELLING'], '<1 day', 'Moderate', ADULT, 'O', 'PRIORITY'],
  ['hg-p-o2', 'haath mein chot lagi, haddi tooti lagti hai', ['INJURY_FALL', 'SUSPECTED_FRACTURE'], '<1 day', 'Moderate', ADULT, 'O', 'PRIORITY'],
  ['hg-p-n1', 'uthte hi chakkar aata hai', ['DIZZINESS'], '4–7 days', 'Mild', ADULT, 'N', 'PRIORITY'],
  ['hg-p-n2', 'pairon mein jhunjhuni rehti hai', ['NUMBNESS'], '>1 week', 'Mild', ADULT, 'N', 'PRIORITY'],
  ['hg-u-m1', 'chalne par saans phoolti hai', ['BREATHLESSNESS'], '1–3 days', 'Moderate', ADULT, 'M', 'URGENT'],
  ['hg-u-m2', 'subah se seene mein dard hai', ['CHEST_PAIN'], '<1 day', 'Moderate', OLDER, 'M', 'URGENT'],
  ['hg-u-o1', 'sir pe chot lagi, darwaze se takraya', ['HEAD_INJURY'], '<1 day', 'Moderate', ADULT, 'O', 'URGENT'],
  ['hg-u-o2', 'accident ke baad pair mein bahut tez dard', ['INJURY_FALL'], '<1 day', 'Severe', ADULT, 'O', 'URGENT'],
  ['hg-u-n1', 'ghar par daura pada tha, ab theek hai', ['SEIZURE'], '<1 day', 'Moderate', ADULT, 'N', 'URGENT'],
  ['hg-u-n2', 'bazaar mein gash aa gaya', ['FAINTING'], '<1 day', 'Moderate', ADULT, 'N', 'URGENT'],
  ['hg-x-m1', 'seene mein dard aur pasina', ['CHEST_PAIN'], '<1 day', 'Severe', RF, 'M', 'URGENT', true],
  ['hg-x-n1', 'achanak ek taraf kamzori, muh tedha', ['WEAKNESS_ONE_SIDE', 'SLURRED_SPEECH'], '<1 day', 'Severe', RF, 'N', 'URGENT', true],
];

// prettier-ignore
const HINDI: Row[] = [
  ['hi-r-m1', 'दो दिन से खांसी और जुकाम', ['COUGH', 'COLD_SORE_THROAT'], '1–3 days', 'Mild', ADULT, 'M', 'ROUTINE'],
  ['hi-r-m2', 'पेशाब में जलन', ['URINARY'], '1–3 days', 'Mild', ADULT, 'M', 'ROUTINE'],
  ['hi-r-o1', 'कमर दर्द रहता है', ['BACK_PAIN'], '>1 week', 'Mild', ADULT, 'O', 'ROUTINE'],
  ['hi-r-o2', 'घुटने में दर्द, सीढ़ी चढ़ने में', ['JOINT_PAIN'], '>1 week', 'Mild', ADULT, 'O', 'ROUTINE'],
  ['hi-r-n1', 'शाम को सिर दर्द होता है', ['HEADACHE'], '4–7 days', 'Mild', ADULT, 'N', 'ROUTINE'],
  ['hi-r-n2', 'पढ़ाई के बाद सिर में दर्द', ['HEADACHE'], '>1 week', 'Mild', ADULT, 'N', 'ROUTINE'],
  ['hi-p-m1', 'तीन दिन से बुखार और बदन दर्द', ['FEVER'], '1–3 days', 'Moderate', ADULT, 'M', 'PRIORITY'],
  ['hi-p-m2', 'दो दिन से दस्त हो रहे हैं', ['DIARRHOEA'], '1–3 days', 'Moderate', ADULT, 'M', 'PRIORITY'],
  ['hi-p-o1', 'सीढ़ी से गिर गया, पैर में सूजन', ['INJURY_FALL', 'SWELLING'], '<1 day', 'Moderate', ADULT, 'O', 'PRIORITY'],
  ['hi-p-o2', 'हाथ में चोट, हड्डी टूटी लगती है', ['INJURY_FALL', 'SUSPECTED_FRACTURE'], '<1 day', 'Moderate', ADULT, 'O', 'PRIORITY'],
  ['hi-p-n1', 'उठते ही चक्कर आता है', ['DIZZINESS'], '4–7 days', 'Mild', ADULT, 'N', 'PRIORITY'],
  ['hi-p-n2', 'पैरों में झुनझुनी रहती है', ['NUMBNESS'], '>1 week', 'Mild', ADULT, 'N', 'PRIORITY'],
  ['hi-u-m1', 'चलने पर सांस फूलती है', ['BREATHLESSNESS'], '1–3 days', 'Moderate', ADULT, 'M', 'URGENT'],
  ['hi-u-m2', 'सुबह से सीने में दर्द', ['CHEST_PAIN'], '<1 day', 'Moderate', OLDER, 'M', 'URGENT'],
  ['hi-u-o1', 'सिर में चोट लगी है', ['HEAD_INJURY'], '<1 day', 'Moderate', ADULT, 'O', 'URGENT'],
  ['hi-u-o2', 'दुर्घटना के बाद पैर में बहुत दर्द', ['INJURY_FALL'], '<1 day', 'Severe', ADULT, 'O', 'URGENT'],
  ['hi-u-n1', 'घर पर दौरा पड़ा था, अब ठीक हैं', ['SEIZURE'], '<1 day', 'Moderate', ADULT, 'N', 'URGENT'],
  ['hi-u-n2', 'आज बाज़ार में चक्कर खाकर गिर गए', ['FAINTING'], '<1 day', 'Moderate', ADULT, 'N', 'URGENT'],
  ['hi-x-n1', 'अचानक लकवा, बोलने में दिक्कत', ['WEAKNESS_ONE_SIDE', 'SLURRED_SPEECH'], '<1 day', 'Severe', RF, 'N', 'URGENT', true],
  ['hi-x-o1', 'हाथ कट गया, खून बंद नहीं हो रहा', ['BLEEDING', 'INJURY_FALL'], '<1 day', 'Severe', ADULT, 'O', 'URGENT', true],
];

function build(lang: TemplateLang, rows: Row[]): SymptomTemplate[] {
  return rows.map(([id, text, chips, duration, severity, ages, dept, band, redFlag]) => ({
    id,
    lang,
    text,
    chips,
    duration,
    severity,
    ages,
    dept,
    band,
    redFlag: redFlag ?? false,
  }));
}

export const SYMPTOM_TEMPLATES: readonly SymptomTemplate[] = [
  ...build('en', EN),
  ...build('hinglish', HINGLISH),
  ...build('hi', HINDI),
];
