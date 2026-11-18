// §14.2 TV voice announcements (pure parts): the spoken text, the voice choice and a
// queue that never lets two announcements overlap. The Web Speech wiring is in
// hooks/use-speech.ts.
//   Hindi:   "टोकन एम शून्य चार तीन, कृपया कमरा एक सौ दो में जाएँ।"
//   English: "Token M zero four three, please go to Room one zero two."

export type SpeechLang = 'hi' | 'en';

const EN_DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const HI_DIGITS = ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ'];

/** Hindi names of the Latin letters, as a Hindi speaker reads a token aloud. */
const HI_LETTERS: Record<string, string> = {
  A: 'ए',
  B: 'बी',
  C: 'सी',
  D: 'डी',
  E: 'ई',
  F: 'एफ़',
  G: 'जी',
  H: 'एच',
  I: 'आई',
  J: 'जे',
  K: 'के',
  L: 'एल',
  M: 'एम',
  N: 'एन',
  O: 'ओ',
  P: 'पी',
  Q: 'क्यू',
  R: 'आर',
  S: 'एस',
  T: 'टी',
  U: 'यू',
  V: 'वी',
  W: 'डब्ल्यू',
  X: 'एक्स',
  Y: 'वाई',
  Z: 'ज़ेड',
};

/** 1–99 in Hindi (irregular, so a table). Index 0 is unused. */
const HI_1_TO_99 = (
  ' एक दो तीन चार पाँच छह सात आठ नौ दस' +
  ' ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस' +
  ' इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस' +
  ' इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस' +
  ' इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास' +
  ' इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ' +
  ' इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर' +
  ' इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी' +
  ' इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे' +
  ' इक्यानबे बानबे तिरानबे चौरानबे पंचानबे छियानबे सत्तानबे अट्ठानबे निन्यानबे'
).split(' ');

/** 0–999 as Hindi words: 102 → "एक सौ दो". */
export function hindiNumber(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999) throw new RangeError(`hindiNumber: ${n}`);
  if (n === 0) return 'शून्य';
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(`${HI_1_TO_99[hundreds]} सौ`);
  if (rest) parts.push(HI_1_TO_99[rest] as string);
  return parts.join(' ');
}

function speakChar(ch: string, lang: SpeechLang): string | null {
  if (/[0-9]/.test(ch)) return (lang === 'hi' ? HI_DIGITS : EN_DIGITS)[Number(ch)] as string;
  const up = ch.toUpperCase();
  if (/[A-Z]/.test(up)) return lang === 'hi' ? (HI_LETTERS[up] as string) : up;
  return null; // hyphens, spaces
}

/** Token read character by character: "M-043" → "M zero four three" / "एम शून्य चार तीन". */
export function tokenToSpeech(token: string, lang: SpeechLang): string {
  return [...token]
    .map((c) => speakChar(c, lang))
    .filter((w): w is string => w !== null)
    .join(' ');
}

/**
 * Room number: Hindi as a number ("एक सौ दो"), English digit by digit ("one zero two"),
 * exactly as in §14.2. A code that isn't a plain number is read character by character.
 */
export function roomToSpeech(roomCode: string, lang: SpeechLang): string {
  const code = roomCode.trim();
  if (lang === 'hi' && /^\d{1,3}$/.test(code)) return hindiNumber(Number(code));
  return tokenToSpeech(code, lang);
}

export interface Announcement {
  lang: SpeechLang;
  text: string;
}

/** The announcement for one call, once per language, in `order` (Settings `ttsOrder`). */
export function announcementTexts(
  call: { token: string; roomCode: string },
  order: readonly string[] = ['hi', 'en'],
): Announcement[] {
  const langs = order.filter((l): l is SpeechLang => l === 'hi' || l === 'en');
  const unique = [...new Set(langs.length ? langs : (['hi', 'en'] as SpeechLang[]))];
  return unique.map((lang) =>
    lang === 'hi'
      ? {
          lang,
          text: `टोकन ${tokenToSpeech(call.token, 'hi')}, कृपया कमरा ${roomToSpeech(call.roomCode, 'hi')} में जाएँ।`,
        }
      : {
          lang,
          text: `Token ${tokenToSpeech(call.token, 'en')}, please go to Room ${roomToSpeech(call.roomCode, 'en')}.`,
        },
  );
}

export const VOICE_LANG: Record<SpeechLang, string> = { hi: 'hi-IN', en: 'en-IN' };

/** hi-IN / en-IN voice if installed, else any voice of that language, else null (default). */
export function pickVoice<V extends { lang: string }>(
  voices: readonly V[],
  bcp47: string,
): V | null {
  const norm = (l: string) => l.replace('_', '-').toLowerCase();
  const want = norm(bcp47);
  const prefix = want.split('-')[0] as string;
  return (
    voices.find((v) => norm(v.lang) === want) ??
    voices.find((v) => norm(v.lang).split('-')[0] === prefix) ??
    null
  );
}

// ---- Non-overlapping queue ----

export interface Speaker<T> {
  /** Start speaking `item`; call `done` once it has finished (or failed). */
  speak(item: T, done: () => void): void;
  /** Stop whatever is being spoken now. */
  cancel(): void;
}

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const defaultTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface SpeechQueue<T> {
  enqueue(items: readonly T[]): void;
  setEnabled(enabled: boolean): void;
  readonly enabled: boolean;
  readonly speaking: boolean;
  readonly pending: number;
}

/**
 * FIFO; one item at a time. Moves on after `done`, or after `timeoutMs` if the engine
 * never reports the end (Chrome sometimes drops `onend`). Disabling clears the queue and
 * stops the current item; items enqueued while disabled are dropped.
 */
export function createSpeechQueue<T>(
  speaker: Speaker<T>,
  { timeoutMs = 15_000, timers = defaultTimers, enabled = true } = {},
): SpeechQueue<T> {
  const queue: T[] = [];
  let on = enabled;
  let speaking = false;
  let token = 0; // guards against a late `done` from an item we already moved past
  let timer: unknown = null;

  const finish = (mine: number) => {
    if (mine !== token || !speaking) return;
    speaking = false;
    if (timer !== null) timers.clear(timer);
    timer = null;
    next();
  };

  const next = () => {
    if (!on || speaking) return;
    const item = queue.shift();
    if (item === undefined) return;
    speaking = true;
    const mine = ++token;
    timer = timers.set(() => {
      speaker.cancel();
      finish(mine);
    }, timeoutMs);
    speaker.speak(item, () => finish(mine));
  };

  return {
    enqueue(items) {
      if (!on) return;
      queue.push(...items);
      next();
    },
    setEnabled(value) {
      on = value;
      if (!value) {
        queue.length = 0;
        if (speaking) {
          speaking = false;
          token++;
          if (timer !== null) timers.clear(timer);
          timer = null;
          speaker.cancel();
        }
      }
    },
    get enabled() {
      return on;
    },
    get speaking() {
      return speaking;
    },
    get pending() {
      return queue.length;
    },
  };
}
