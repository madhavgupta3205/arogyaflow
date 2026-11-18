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

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

/** "18 Nov 2026" in IST. Returns "–" for a missing or invalid date. */
export function formatDate(value: Date | string | number | null | undefined): string {
  if (value === null || value === undefined) return '–';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return dateFormat.format(date);
}

/** "18 Nov 2026, 10:42" in IST. */
export function formatDateTime(value: Date | string | number | null | undefined): string {
  const d = formatDate(value);
  return d === '–' ? d : `${d}, ${formatClock(value)}`;
}

const dateKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });

/** "2026-11-18": the IST calendar date of an instant (to compare days). */
export function istDateKey(at: Date): string {
  return dateKeyFormat.format(at);
}

/** "09:05" → minutes since midnight; null if malformed. */
export function hhmmToMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Minutes since IST midnight for an instant. */
export function istMinutesOfDay(at: Date): number {
  const [h, m] = formatClock(at).split(':').map(Number) as [number, number];
  return h * 60 + m;
}

/** §18 registrationCloseTime: true once the IST clock is at or past it. */
export function isAfterTime(now: Date, hhmm: string): boolean {
  const close = hhmmToMinutes(hhmm);
  return close !== null && istMinutesOfDay(now) >= close;
}

/** "04:59" countdown (mm:ss) from ms; "00:00" once it has passed. */
export function formatCountdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00';
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Time since a moment, "02:41" ("1:02:41" past an hour); never negative. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

const dateFormatHi = new Intl.DateTimeFormat('hi-IN', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

/** Public pages: "18 Nov 2026" in English, "18 नवंबर 2026" in Hindi (IST). */
export function formatDateIn(
  value: Date | string | number | null | undefined,
  lang: 'en' | 'hi',
): string {
  if (lang === 'en') return formatDate(value);
  if (value === null || value === undefined) return '–';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return dateFormatHi.format(date);
}
