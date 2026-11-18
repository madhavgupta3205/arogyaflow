// Toast list rule (pure): at most 2 toasts on screen; a new one pushes out the oldest
// (Prompt 6 follow-up: stacked toasts covered the patient header).

export const MAX_TOASTS = 2;

/** Append `item`, keeping only the newest `max`. */
export function pushToast<T>(list: readonly T[], item: T, max = MAX_TOASTS): T[] {
  return [...list, item].slice(-Math.max(1, max));
}
