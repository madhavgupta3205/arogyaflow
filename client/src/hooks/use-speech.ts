import * as React from 'react';
import {
  announcementTexts,
  createSpeechQueue,
  pickVoice,
  VOICE_LANG,
  type Announcement,
  type SpeechQueue,
} from '@/lib/speech';

// §14.2 voice on the TV: Web Speech API (speechSynthesis), queued so announcements
// never overlap. Browsers allow speech only after a click (E28: "Enable sound").

function synth(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
    ? window.speechSynthesis
    : null;
}

export interface TvVoice {
  /** "Enable sound" was clicked on this page load (E28). */
  ready: boolean;
  /** Sound on/off toggle (§14.2). */
  on: boolean;
  /** The browser has no speechSynthesis. */
  unsupported: boolean;
  enable: () => void;
  setOn: (on: boolean) => void;
  announce: (call: { token: string; roomCode: string }, order: readonly string[]) => void;
}

export function useTvVoice(): TvVoice {
  const [ready, setReady] = React.useState(false);
  const [on, setOnState] = React.useState(false);
  const unsupported = synth() === null;
  const [queue] = React.useState<SpeechQueue<Announcement>>(() =>
    createSpeechQueue<Announcement>(
      {
        speak(item, done) {
          const s = synth();
          if (!s) return done();
          const u = new SpeechSynthesisUtterance(item.text);
          u.lang = VOICE_LANG[item.lang];
          const voice = pickVoice(s.getVoices(), u.lang);
          if (voice) u.voice = voice;
          u.rate = 0.9;
          u.onend = () => done();
          u.onerror = () => done();
          s.speak(u);
        },
        cancel() {
          synth()?.cancel();
        },
      },
      { enabled: false },
    ),
  );

  // Voices load asynchronously in Chrome; touching getVoices() starts the load.
  React.useEffect(() => {
    const s = synth();
    if (!s) return;
    s.getVoices();
    const onChange = () => s.getVoices();
    s.addEventListener?.('voiceschanged', onChange);
    return () => s.removeEventListener?.('voiceschanged', onChange);
  }, []);

  React.useEffect(() => () => queue.setEnabled(false), [queue]);

  const setOn = React.useCallback(
    (value: boolean) => {
      queue.setEnabled(value);
      setOnState(value);
    },
    [queue],
  );

  const enable = React.useCallback(() => {
    const s = synth();
    if (s) {
      // A first (silent) utterance inside the click unlocks speech for the page.
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      s.speak(u);
    }
    setReady(true);
    setOn(true);
  }, [setOn]);

  const announce = React.useCallback(
    (call: { token: string; roomCode: string }, order: readonly string[]) => {
      queue.enqueue(announcementTexts(call, order));
    },
    [queue],
  );

  return { ready, on, unsupported, enable, setOn, announce };
}
