// Dates are 'YYYY-MM-DD' in IST; token sequences reset at 00:00 IST (PRD §12.1).
const IST_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function istDate(d: Date = new Date()): string {
  return IST_DATE.format(d);
}

/** A Date at the given IST wall-clock time on the given IST date. */
export function istDateTime(date: string, hhmm: string): Date {
  return new Date(`${date}T${hhmm}:00+05:30`);
}

/** IST date string `days` days before `date`. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00+05:30`);
  d.setUTCDate(d.getUTCDate() + days);
  return istDate(d);
}
