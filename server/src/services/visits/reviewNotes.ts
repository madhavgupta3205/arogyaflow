// §11.3 Review screen: a visit can be reviewed more than once (T15 Order more tests → a
// second check-in). Each review's notes/advice are appended under a dated heading
// ("Review — 19 Nov, 10:42") instead of overwriting the earlier review. Pure.

const PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** "Review — 19 Nov, 10:42" (IST). */
export function reviewHeading(at: Date): string {
  const p = Object.fromEntries(PARTS.formatToParts(at).map((x) => [x.type, x.value]));
  return `Review — ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}

/** The stored text after this review: earlier text kept, new entry under its heading. */
export function appendReviewEntry(existing: string | undefined, text: string, at: Date): string {
  const entry = `${reviewHeading(at)}\n${text.trim()}`;
  const before = existing?.trim();
  return before ? `${before}\n\n${entry}` : entry;
}
