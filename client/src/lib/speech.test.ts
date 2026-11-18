import { describe, expect, it } from 'vitest';
import {
  announcementTexts,
  createSpeechQueue,
  hindiNumber,
  pickVoice,
  roomToSpeech,
  tokenToSpeech,
  type Speaker,
  type Timers,
} from './speech';

describe('§14.2 spoken text', () => {
  it('tokens are read character by character', () => {
    expect(tokenToSpeech('M-043', 'en')).toBe('M zero four three');
    expect(tokenToSpeech('M-043', 'hi')).toBe('एम शून्य चार तीन');
    expect(tokenToSpeech('NR-002', 'en')).toBe('N R zero zero two');
    expect(tokenToSpeech('NR-002', 'hi')).toBe('एन आर शून्य शून्य दो');
    expect(tokenToSpeech('O-110', 'hi')).toBe('ओ एक एक शून्य');
  });

  it('Hindi numbers 0–999', () => {
    expect(hindiNumber(0)).toBe('शून्य');
    expect(hindiNumber(7)).toBe('सात');
    expect(hindiNumber(45)).toBe('पैंतालीस');
    expect(hindiNumber(99)).toBe('निन्यानबे');
    expect(hindiNumber(100)).toBe('एक सौ');
    expect(hindiNumber(102)).toBe('एक सौ दो');
    expect(hindiNumber(201)).toBe('दो सौ एक');
    expect(hindiNumber(301)).toBe('तीन सौ एक');
    expect(hindiNumber(999)).toBe('नौ सौ निन्यानबे');
    expect(() => hindiNumber(1000)).toThrow(RangeError);
    expect(() => hindiNumber(1.5)).toThrow(RangeError);
  });

  it('rooms: Hindi as a number, English digit by digit; other codes spelled', () => {
    expect(roomToSpeech('102', 'hi')).toBe('एक सौ दो');
    expect(roomToSpeech('102', 'en')).toBe('one zero two');
    expect(roomToSpeech('E-1', 'en')).toBe('E one');
    expect(roomToSpeech('E-1', 'hi')).toBe('ई एक');
  });

  it('matches the PRD examples exactly, Hindi then English', () => {
    expect(announcementTexts({ token: 'M-043', roomCode: '102' })).toEqual([
      { lang: 'hi', text: 'टोकन एम शून्य चार तीन, कृपया कमरा एक सौ दो में जाएँ।' },
      { lang: 'en', text: 'Token M zero four three, please go to Room one zero two.' },
    ]);
  });

  it('language order follows Settings ttsOrder; bad/empty orders fall back', () => {
    const call = { token: 'M-001', roomCode: '101' };
    expect(announcementTexts(call, ['en', 'hi']).map((a) => a.lang)).toEqual(['en', 'hi']);
    expect(announcementTexts(call, ['en']).map((a) => a.lang)).toEqual(['en']);
    expect(announcementTexts(call, ['xx']).map((a) => a.lang)).toEqual(['hi', 'en']);
    expect(announcementTexts(call, ['hi', 'hi']).map((a) => a.lang)).toEqual(['hi']);
  });
});

describe('pickVoice', () => {
  const voices = [
    { name: 'Samantha', lang: 'en-US' },
    { name: 'Rishi', lang: 'en_IN' },
    { name: 'Lekha', lang: 'hi-IN' },
  ];
  it('exact hi-IN / en-IN first (underscore tolerated)', () => {
    expect(pickVoice(voices, 'hi-IN')?.name).toBe('Lekha');
    expect(pickVoice(voices, 'en-IN')?.name).toBe('Rishi');
  });
  it('then any voice of the language, else null (browser default)', () => {
    expect(pickVoice([{ name: 'Samantha', lang: 'en-US' }], 'en-IN')?.name).toBe('Samantha');
    expect(pickVoice([{ name: 'Samantha', lang: 'en-US' }], 'hi-IN')).toBeNull();
    expect(pickVoice([], 'hi-IN')).toBeNull();
  });
});

describe('createSpeechQueue (never overlaps)', () => {
  function fake() {
    const log: string[] = [];
    let pendingDone: (() => void) | null = null;
    let active = 0;
    let maxActive = 0;
    const speaker: Speaker<string> = {
      speak(item, done) {
        active++;
        maxActive = Math.max(maxActive, active);
        log.push(`start ${item}`);
        pendingDone = () => {
          active--;
          log.push(`end ${item}`);
          done();
        };
      },
      cancel() {
        if (pendingDone) {
          active--;
          log.push('cancel');
          pendingDone = null;
        }
      },
    };
    const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
    const fakeTimers: Timers = {
      set: (fn, ms) => {
        const t = { fn, ms, cleared: false };
        timers.push(t);
        return t;
      },
      clear: (h) => {
        (h as { cleared: boolean }).cleared = true;
      },
    };
    const end = () => {
      const d = pendingDone;
      pendingDone = null;
      d?.();
    };
    return { log, speaker, timers, fakeTimers, end, maxActive: () => maxActive };
  }

  it('plays items one after another in order', () => {
    const f = fake();
    const q = createSpeechQueue(f.speaker, { timers: f.fakeTimers });
    q.enqueue(['a-hi', 'a-en']);
    q.enqueue(['b-hi', 'b-en']);
    expect(q.speaking).toBe(true);
    expect(q.pending).toBe(3);
    f.end();
    f.end();
    f.end();
    f.end();
    expect(f.log).toEqual([
      'start a-hi',
      'end a-hi',
      'start a-en',
      'end a-en',
      'start b-hi',
      'end b-hi',
      'start b-en',
      'end b-en',
    ]);
    expect(f.maxActive()).toBe(1);
    expect(q.speaking).toBe(false);
  });

  it('moves on when the engine never reports the end (timeout guard)', () => {
    const f = fake();
    const q = createSpeechQueue(f.speaker, { timers: f.fakeTimers, timeoutMs: 9000 });
    q.enqueue(['a', 'b']);
    expect(f.timers[0]?.ms).toBe(9000);
    f.timers[0]!.fn(); // onend lost
    expect(f.log).toEqual(['start a', 'cancel', 'start b']);
    expect(q.pending).toBe(0);
  });

  it('a late done from an abandoned item does not skip the next one', () => {
    const f = fake();
    const dones: (() => void)[] = [];
    const speaker: Speaker<string> = {
      speak: (_i, done) => void dones.push(done),
      cancel: () => {},
    };
    const q = createSpeechQueue(speaker, { timers: f.fakeTimers });
    q.enqueue(['a', 'b', 'c']);
    f.timers[0]!.fn(); // a times out → b starts
    dones[0]!(); // a's late onend
    expect(dones).toHaveLength(2); // c has not started
    dones[1]!();
    expect(dones).toHaveLength(3);
  });

  it('sound off clears the queue and stops; enqueue while off is dropped', () => {
    const f = fake();
    const q = createSpeechQueue(f.speaker, { timers: f.fakeTimers });
    q.enqueue(['a', 'b']);
    q.setEnabled(false);
    expect(f.log).toEqual(['start a', 'cancel']);
    expect(q.pending).toBe(0);
    expect(q.speaking).toBe(false);
    q.enqueue(['c']);
    expect(q.pending).toBe(0);
    q.setEnabled(true);
    q.enqueue(['d']);
    expect(f.log.at(-1)).toBe('start d');
  });

  it('starts disabled when asked (TV before "Enable sound")', () => {
    const f = fake();
    const q = createSpeechQueue(f.speaker, { timers: f.fakeTimers, enabled: false });
    q.enqueue(['a']);
    expect(f.log).toEqual([]);
    expect(q.enabled).toBe(false);
  });
});
