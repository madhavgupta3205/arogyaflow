// PRD §8.5: the single keyword config for triage (English, Hinglish, Devanagari).
// Phrases beyond the ones printed in §8.5 are drafts for review (see PROGRESS.md).
//
// Phrase syntax:
//   - matched case-insensitively on whole words, after normalize() (both sides)
//   - a trailing `*` matches any word ending ("vomit*" → vomiting, vomited)
//   - a space matches any run of whitespace
//   - some romanised words match their common spellings (TOKEN_VARIANTS)

import type { RedFlagKey, SignalKey, SymptomKey } from './types.js';

/** Symptom synonyms: free text → chip key (§8.4 step 1 `keywordSymptoms`). */
export const SYMPTOM_KEYWORDS: Record<SymptomKey, readonly string[]> = {
  FEVER: ['fever*', 'temperature', 'bukhar', 'bukhaar', 'bukar', 'taap', 'बुखार', 'ताप'],
  COUGH: ['cough*', 'khansi', 'khaansi', 'khasi', 'खांसी'],
  COLD_SORE_THROAT: [
    'cold',
    'sore throat',
    'throat pain',
    'runny nose',
    'zukam',
    'jukam',
    'zukaam',
    'nazla',
    'gala kharab',
    'gale mein kharash',
    'gale mein dard',
    'जुकाम',
    'नजला',
    'गले में खराश',
    'गले में दर्द',
  ],
  CHEST_PAIN: [
    'chest pain',
    'pain in chest',
    'pain in my chest',
    'pain in the chest',
    'chest tightness',
    'chhati mein dard',
    'chati mein dard',
    'chhaati mein dard',
    'seene mein dard',
    'sine mein dard',
    'seena dard',
    'dil mein dard',
    'सीने में दर्द',
    'छाती में दर्द',
    'दिल में दर्द',
  ],
  BREATHLESSNESS: [
    'breathless*',
    'shortness of breath',
    'short of breath',
    'difficulty breathing',
    'difficulty in breathing',
    'breathing difficulty',
    'breathing problem',
    'saans phool*',
    'saans lene mein dikkat',
    'saans lene mein takleef',
    'saans lene mein pareshani',
    'saans ki takleef',
    'saans ki dikkat',
    'dam phool*',
    'सांस फूल*',
    'सांस लेने में दिक्कत',
    'सांस लेने में तकलीफ',
    'सांस की तकलीफ',
    'दम फूल*',
  ],
  HEADACHE: [
    'headache*',
    'head pain',
    'sir dard',
    'sar dard',
    'sirdard',
    'sir mein dard',
    'sar mein dard',
    'सिरदर्द',
    'सिर दर्द',
    'सिर में दर्द',
  ],
  DIZZINESS: ['dizz*', 'giddiness', 'giddy', 'vertigo', 'chakkar', 'chakar', 'चक्कर'],
  FAINTING: [
    'faint*',
    'passed out',
    'blacked out',
    'gash aa*',
    'chakkar kha kar gir*',
    'chakkar khakar gir*',
    'chakkar aake gir*',
    'chakkar aa kar gir*',
    'गश',
    'चक्कर खाकर गिर*',
    'चक्कर आकर गिर*',
  ],
  SEIZURE: [
    'seizure*',
    'fits',
    'convuls*',
    'epilep*',
    'daura',
    'daure',
    'mirgi',
    'mirgee',
    'jhatke',
    'jhatka',
    'दौरा',
    'दौरे',
    'मिर्गी',
    'झटके',
  ],
  WEAKNESS_ONE_SIDE: [
    'weakness on one side',
    'one side weak*',
    'one sided weakness',
    'left side weakness',
    'right side weakness',
    'paralys*',
    'lakwa',
    'lakhwa',
    'laqwa',
    'ek taraf kamzori',
    'ek side kamzori',
    'लकवा',
    'एक तरफ कमजोरी',
  ],
  SLURRED_SPEECH: [
    'slurred speech',
    'slurring',
    'face droop*',
    'drooping face',
    'face deviat*',
    'muh tedha',
    'munh tedha',
    'muh tedhi',
    'zuban ladkhada*',
    'jaban ladkhada*',
    'bolne mein dikkat',
    'मुंह टेढा',
    'जबान लडखडा*',
    'बोलने में दिक्कत',
  ],
  NUMBNESS: [
    'numb*',
    'tingling',
    'pins and needles',
    'sunn',
    'sunnpan',
    'jhunjhuni',
    'jhunjhunahat',
    'सुन्न*',
    'झुनझुनी',
  ],
  STOMACH_PAIN: [
    'stomach pain',
    'stomach ache',
    'stomachache',
    'abdominal pain',
    'abdomen pain',
    'tummy pain',
    'pet dard',
    'pet mein dard',
    'पेट दर्द',
    'पेट में दर्द',
  ],
  VOMITING: ['vomit*', 'throwing up', 'ulti', 'ultee', 'ultiyan', 'उल्टी', 'उलटी'],
  DIARRHOEA: ['diarrh*', 'loose motion*', 'loose stools', 'dast', 'daste', 'दस्त'],
  INJURY_FALL: [
    'injur*',
    'fell',
    'fall',
    'fallen',
    'accident',
    'chot',
    'chot lag*',
    'gir gaya',
    'gir gayi',
    'gir gaye',
    'gir pada',
    'gir padi',
    'चोट',
    'गिर गया',
    'गिर गई',
    'गिर गए',
    'गिर पड*',
    'दुर्घटना',
  ],
  HEAD_INJURY: [
    'head injury',
    'injury to head',
    'injury on head',
    'hit my head',
    'hit his head',
    'hit her head',
    'sir pe chot',
    'sir mein chot',
    'sar pe chot',
    'sar mein chot',
    'sir phat*',
    'सिर पे चोट',
    'सिर में चोट',
  ],
  JOINT_PAIN: [
    'joint pain',
    'joints pain',
    'pain in joints',
    'knee pain',
    'arthritis',
    'jodon mein dard',
    'jodo mein dard',
    'ghutne mein dard',
    'ghutno mein dard',
    'जोडों में दर्द',
    'घुटने में दर्द',
    'घुटनों में दर्द',
  ],
  BACK_PAIN: [
    'back pain',
    'backache',
    'lower back',
    'kamar dard',
    'kamar mein dard',
    'peeth dard',
    'peeth mein dard',
    'कमर दर्द',
    'कमर में दर्द',
    'पीठ दर्द',
    'पीठ में दर्द',
  ],
  SWELLING: ['swell*', 'swollen', 'sujan', 'soojan', 'sooja', 'suja', 'सूजन'],
  SUSPECTED_FRACTURE: [
    'fractur*',
    'broken bone',
    'bone broken',
    'haddi tut*',
    'haddi toot*',
    'हड्डी टूट*',
  ],
  BLEEDING: [
    'bleed*',
    'blood loss',
    'blood coming',
    'khoon beh*',
    'khoon aa*',
    'khoon nikal*',
    'खून बह*',
    'खून आ*',
    'खून निकल*',
    'रक्तस्राव',
  ],
  BURN: [
    'burn',
    'burns',
    'burnt',
    'burned',
    'jal gaya',
    'jal gayi',
    'jal gaye',
    'jala',
    'jhulas*',
    'जल गया',
    'जल गई',
    'जल गए',
    'जला',
    'झुलस*',
  ],
  SKIN_RASH: [
    'rash*',
    'itch*',
    'hives',
    'daane',
    'dane',
    'chakatte',
    'khujli',
    'दाने',
    'चकत्ते',
    'खुजली',
  ],
  URINARY: ['urin*', 'peshab', 'peshaab', 'pishab', 'पेशाब', 'मूत्र'],
  PREGNANCY: [
    'pregnan*',
    'expecting a baby',
    'garbhvati',
    'garbhavati',
    'pet se',
    'गर्भवती',
    'गर्भ',
    'गर्भावस्था',
  ],
  POISONING: [
    'poison*',
    'pesticide',
    'zeher',
    'zehar',
    'zahar',
    'jahar',
    'keetnashak',
    'जहर',
    'विष',
    'कीटनाशक',
  ],
  ANIMAL_BITE: [
    'snake bite',
    'snakebite',
    'dog bite',
    'dog bit',
    'animal bite',
    'bitten',
    'bit by',
    'saanp',
    'saap',
    'sanp',
    'kutte ne kata',
    'kutte ne kaata',
    'kutta kaat*',
    'bandar ne kata',
    'सांप',
    'कुत्ते ने काटा',
    'काट लिया',
  ],
  SELF_HARM: [
    'suicid*',
    'kill myself',
    'end my life',
    'self harm',
    'hurt myself',
    'want to die',
    'khudkushi',
    'khud kushi',
    'aatmahatya',
    'atmahatya',
    'marna chahta',
    'marna chahti',
    'jaan dena',
    'आत्महत्या',
    'खुदकुशी',
    'मरना चाहता',
    'मरना चाहती',
  ],
};

/** Modifiers that are not chips (§8.5 CARDIAC / ACTIVE_SEIZURE / PREGNANCY_DANGER, §8.6 dehydration). */
export const SIGNAL_KEYWORDS: Record<SignalKey, readonly string[]> = {
  SWEATING: ['sweat*', 'pasina', 'paseena', 'pasine', 'पसीना', 'पसीने'],
  LEFT_ARM_PAIN: [
    'left arm pain',
    'pain in left arm',
    'pain in the left arm',
    'pain in my left arm',
    'baayen haath mein dard',
    'bayen haath mein dard',
    'baaye haath mein dard',
    'baayein haath mein dard',
    'left haath mein dard',
    'बाएं हाथ में दर्द',
    'बाएं बाजू में दर्द',
  ],
  JAW_PAIN: [
    'jaw pain',
    'pain in jaw',
    'pain in the jaw',
    'jabde mein dard',
    'jabda dard',
    'जबडे में दर्द',
  ],
  ONGOING: [
    'abhi',
    'abhi bhi',
    'ongoing',
    'still',
    'continuous',
    'not stopping',
    "won't stop",
    'ruk nahi raha',
    'ruk nahi rahi',
    'ruk nahi rahe',
    'band nahi ho raha',
    'अभी',
    'रुक नहीं रहा',
    'रुक नहीं रही',
    'रुक नहीं रहे',
  ],
  WEAKNESS: ['weak*', 'kamzori', 'kamjori', 'kamzor', 'कमजोरी', 'कमजोर', 'chakkar aur kamzori'],
  SEVERE_PAIN: [
    'severe pain',
    'very painful',
    'unbearable pain',
    'tez dard',
    'bahut dard',
    'bahut tez dard',
    'तेज दर्द',
    'बहुत दर्द',
  ],
};

/** Phrases that raise a red flag on their own (§8.5 quoted text triggers). */
export const DIRECT_RED_FLAG_KEYWORDS: Partial<Record<RedFlagKey, readonly string[]>> = {
  RESPIRATORY: [
    "can't breathe",
    'cant breathe',
    'cannot breathe',
    'can not breathe',
    'unable to breathe',
    'not able to breathe',
    'saans nahi aa rahi',
    'saans nahi aa raha',
    'saans nahi le pa*',
    'सांस नहीं',
  ],
  UNCONSCIOUS: [
    'unconscious*',
    'not responding',
    'unresponsive',
    'behosh*',
    'hosh nahi',
    'बेहोश*',
    'होश नहीं',
  ],
  SEVERE_BLEEDING: [
    'heavy bleeding',
    'bleeding heavily',
    'bleeding a lot',
    "bleeding won't stop",
    'bleeding not stopping',
    'lot of blood',
    'khoon band nahi',
    'khoon nahi ruk*',
    'bahut khoon',
    'खून बंद नहीं',
    'खून नहीं रुक*',
    'बहुत खून',
  ],
};

/** Common romanised spellings: a phrase token on the left also matches each spelling on the right. */
const TOKEN_VARIANTS: Record<string, readonly string[]> = {
  mein: ['mein', 'mei', 'me', 'main', 'mai', 'men'],
  nahi: ['nahi', 'nahin', 'nhi', 'nai'],
  saans: ['saans', 'sans', 'saas', 'swas', 'swaas'],
  pe: ['pe', 'par', 'pr'],
  sir: ['sir', 'sar'],
  dard: ['dard', 'darad', 'dardh'],
  seene: ['seene', 'sine', 'seeney'],
  kamzori: ['kamzori', 'kamjori', 'kamzoori'],
  haath: ['haath', 'hath'],
};

const NUKTA = /़/g;
const CHANDRABINDU = /ँ/g;

/** Case-fold and fold Devanagari spelling variants (nukta, chandrabindu → anusvara). */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(NUKTA, '')
    .replace(CHANDRABINDU, 'ं')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORD_CHAR = '[\\p{L}\\p{M}\\p{N}]';

function compile(phrase: string): RegExp {
  const prefix = phrase.endsWith('*');
  const tokens = normalize(prefix ? phrase.slice(0, -1) : phrase).split(' ');
  const body = tokens
    .map((t) => {
      const variants = TOKEN_VARIANTS[t];
      return variants ? `(?:${variants.map(escapeRe).join('|')})` : escapeRe(t);
    })
    .join('\\s+');
  return new RegExp(`(?<!${WORD_CHAR})${body}${prefix ? '' : `(?!${WORD_CHAR})`}`, 'u');
}

/** Compiles a phrase table (same syntax as above) once; match it with `tableHits`. */
export function compileTable<K extends string>(
  table: Partial<Record<K, readonly string[]>>,
): [K, RegExp[]][] {
  return (Object.entries(table) as [K, readonly string[]][]).map(([k, phrases]) => [
    k,
    phrases.map(compile),
  ]);
}

const SYMPTOM_RES = compileTable(SYMPTOM_KEYWORDS);
const SIGNAL_RES = compileTable(SIGNAL_KEYWORDS);
const DIRECT_RES = compileTable(DIRECT_RED_FLAG_KEYWORDS);

/** Keys of a compiled table with a phrase in `text` (already `normalize`d). */
export function tableHits<K extends string>(table: [K, RegExp[]][], text: string): K[] {
  return table.filter(([, res]) => res.some((re) => re.test(text))).map(([k]) => k);
}

export interface KeywordCheck {
  keywordSymptoms: SymptomKey[];
  signals: SignalKey[];
  keywordRedFlags: RedFlagKey[];
}

/** §8.4 step 1: pure keyword scan of the free text. No negation handling (known limitation). */
export function keywordCheck(freeText: string | undefined): KeywordCheck {
  const text = normalize(freeText ?? '');
  if (!text) return { keywordSymptoms: [], signals: [], keywordRedFlags: [] };
  return {
    keywordSymptoms: tableHits(SYMPTOM_RES, text),
    signals: tableHits(SIGNAL_RES, text),
    keywordRedFlags: tableHits(DIRECT_RES, text),
  };
}

/**
 * §8.10 (keywords + rules < 50 ms): V8 compiles these regexes on first use, which takes
 * ~0.2 s for Latin text and ~0.5 s for the first Devanagari text (Prompt 9 benchmark).
 * The server calls this once at start so the first registration isn't the slow one.
 */
export function warmUpKeywords(): number {
  const t0 = performance.now();
  for (const text of [
    'fever and cough since 2 days',
    'do din se bukhar aur khansi',
    'दो दिन से बुखार और खांसी',
  ]) {
    keywordCheck(text);
  }
  return Math.round(performance.now() - t0);
}
