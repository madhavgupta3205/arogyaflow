// Display formats from arogya-ui §5: times as "10:42", waits as "42 min",
// ranges as "25–40 min" (en dash). Times are shown in IST.

const clockFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Kolkata',
});

/** "10:42" in IST. Returns "–" for a missing or invalid date. */
export function formatClock(value: Date | string | number | null | undefined): string {
  if (value === null || value === undefined) return '–';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return clockFormat.format(date);
}

/** "42 min". Rounds to whole minutes; negatives become 0. */
export function formatMinutes(minutes: number): string {
  if (!Number.isFinite(minutes)) return '–';
  return `${Math.max(0, Math.round(minutes))} min`;
}

/** "25–40 min", or "25 min" when both ends are equal. */
export function formatRange(low: number, high: number): string {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return '–';
  const a = Math.max(0, Math.round(Math.min(low, high)));
  const b = Math.max(0, Math.round(Math.max(low, high)));
  return a === b ? `${a} min` : `${a}–${b} min`;
}

/** Whole minutes elapsed between two instants (never negative). */
export function minutesBetween(from: Date | string | number, to: Date | string | number): number {
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.floor(ms / 60_000));
}
