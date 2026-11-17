import { istDate } from '../../lib/date.js';
import type { VisitStatus } from '../../models/enums.js';

/**
 * E29 catch-up (pure): the IST dates, strictly before `today`, that still have visits
 * a day-end would have closed — WAITING/CALLED by `arrivalAt`, MISSED by `missedAt`.
 * Sorted oldest first. Today is never returned.
 */
export function pastDatesToClose(
  open: readonly { status: VisitStatus; arrivalAt: Date; missedAt?: Date | null }[],
  today: string,
): string[] {
  const dates = new Set<string>();
  for (const v of open) {
    const at = v.status === 'MISSED' ? v.missedAt : v.arrivalAt;
    if (!at) continue;
    const d = istDate(at);
    if (d < today) dates.add(d);
  }
  return [...dates].sort();
}
