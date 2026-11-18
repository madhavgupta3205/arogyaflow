import * as React from 'react';

// §11.5 CALLED alert: a short beep and a vibration while the page is open.
// Phone browsers block both until the person has tapped the page, so the patient page
// offers "Turn on alerts" (approved Prompt 7). Every API is optional: iOS Safari has no
// Vibration API, and AudioContext can be missing or blocked.

type AudioCtor = typeof AudioContext;

function audioCtor(): AudioCtor | null {
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function beep(ctx: AudioContext, startAt: number, ms: number) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = 880;
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(0.4, startAt + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + ms / 1000);
  osc.connect(gain).connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + ms / 1000 + 0.02);
}

/** Browsers allow sound and vibration only after the person has tapped the page. */
function hasTapped(): boolean {
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } })
    .userActivation;
  return ua ? ua.hasBeenActive : true;
}

function vibrate(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Not supported or blocked.
  }
}

export interface CalledAlert {
  /** True after "Turn on alerts" was tapped on this page load. */
  enabled: boolean;
  /** Call from the button's click (a user gesture unlocks sound and vibration). */
  enable: () => void;
  /** Beep twice and vibrate; best effort (works once the page has been tapped at all). */
  fire: () => void;
}

export function useCalledAlert(): CalledAlert {
  const ctxRef = React.useRef<AudioContext | null>(null);
  const [enabled, setEnabled] = React.useState(false);

  const context = React.useCallback((): AudioContext | null => {
    if (ctxRef.current) return ctxRef.current;
    const Ctor = audioCtor();
    if (!Ctor) return null;
    try {
      ctxRef.current = new Ctor();
    } catch {
      return null;
    }
    return ctxRef.current;
  }, []);

  const enable = React.useCallback(() => {
    const ctx = context();
    if (ctx) {
      void ctx.resume().catch(() => undefined);
      try {
        beep(ctx, ctx.currentTime, 120); // confirms sound works
      } catch {
        // ignore
      }
    }
    vibrate(50);
    setEnabled(true);
  }, [context]);

  const fire = React.useCallback(() => {
    if (!hasTapped()) return; // blocked anyway; avoids the browser's console warnings
    const ctx = context();
    if (ctx) {
      void ctx.resume().catch(() => undefined);
      try {
        beep(ctx, ctx.currentTime, 200);
        beep(ctx, ctx.currentTime + 0.35, 200);
      } catch {
        // ignore
      }
    }
    vibrate([300, 150, 300]);
  }, [context]);

  React.useEffect(
    () => () => {
      void ctxRef.current?.close().catch(() => undefined);
    },
    [],
  );

  return { enabled, enable, fire };
}
