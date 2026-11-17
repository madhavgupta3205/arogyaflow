// PRD §18: "A housekeeping job runs every 60 s: expires missed windows (T7), review
// validity (T13), reservations, and day-end (T16)." Plus E29: after a restart, past
// days that were never closed are closed (never today).
import { addDays, istDate, istDateTime } from '../../lib/date.js';
import { now as clockNow } from '../../lib/clock.js';
import type { DeptCode } from '../../models/enums.js';
import { getSettings } from '../../models/Settings.js';
import { Visit } from '../../models/Visit.js';
import { ensureTodayRoster } from '../../seed/roster.js';
import { emitEvent, queueChanged } from '../../socket/events.js';
import type { LeanVisit } from '../queue/queries.js';
import { closeDay, type DayEndResult } from '../visits/dayEnd.js';
import { expireMissed } from '../visits/missed.js';
import { expireReviews } from '../visits/reviews.js';
import { pastDatesToClose } from './catchUp.js';

/** §18 states the period in prose, not as a Settings key (like the §7.7 constants). */
export const HOUSEKEEPING_INTERVAL_MS = 60_000;

/**
 * Reservations are already ignored at query time once they pass (§7.3); this clears
 * the field and tells the dept's screens to refetch, so "Yours" markers disappear.
 */
export async function expireReservations(now: Date): Promise<number> {
  const due = await Visit.find(
    { status: 'WAITING', lane: 'REVIEW', reviewReservedUntil: { $lte: now } },
    { _id: 1, deptCode: 1 },
  ).lean<Pick<LeanVisit, '_id' | 'deptCode'>[]>();
  if (due.length === 0) return 0;
  const r = await Visit.updateMany(
    { _id: { $in: due.map((v) => v._id) }, reviewReservedUntil: { $lte: now } },
    { $unset: { reviewReservedUntil: 1 } },
  );
  for (const dept of new Set<DeptCode>(due.map((v) => v.deptCode))) emitEvent(queueChanged(dept));
  return r.modifiedCount;
}

export interface HousekeepingReport {
  rosterCreated: number;
  caughtUp: Record<string, DayEndResult>;
  dayEnd: DayEndResult | null;
  expiredMissed: number;
  expiredReviews: number;
  expiredReservations: number;
  errors: string[];
}

/** One housekeeping tick. Each step is isolated so one failure can't block the rest. */
export async function runHousekeeping(now: Date): Promise<HousekeepingReport> {
  const today = istDate(now);
  const ctx = { now };
  const report: HousekeepingReport = {
    rosterCreated: 0,
    caughtUp: {},
    dayEnd: null,
    expiredMissed: 0,
    expiredReviews: 0,
    expiredReservations: 0,
    errors: [],
  };
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      report.errors.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // E29 / §5.4: today's roster, created once, never re-seeded.
  await step('roster', async () => {
    report.rosterCreated = await ensureTodayRoster(today);
  });

  // E29 catch-up: past days only, each closed up to the END of that day.
  await step('catch-up', async () => {
    const open = await Visit.find(
      { status: { $in: ['WAITING', 'CALLED', 'MISSED'] } },
      { status: 1, arrivalAt: 1, missedAt: 1 },
    ).lean<Pick<LeanVisit, 'status' | 'arrivalAt' | 'missedAt'>[]>();
    for (const date of pastDatesToClose(open, today)) {
      const cutoff = istDateTime(addDays(date, 1), '00:00');
      report.caughtUp[date] = await closeDay(ctx, date, { cutoff });
    }
  });

  // T16 today, once OPD has closed (idempotent: only arrivals before close).
  await step('day-end', async () => {
    const s = await getSettings();
    if (now.getTime() >= istDateTime(today, s.opdCloseTime).getTime()) {
      report.dayEnd = await closeDay(ctx, today);
    }
  });

  await step('T7', async () => {
    report.expiredMissed = await expireMissed(ctx);
  });
  await step('T13', async () => {
    report.expiredReviews = await expireReviews(ctx);
  });
  await step('reservations', async () => {
    report.expiredReservations = await expireReservations(now);
  });
  return report;
}

function worthLogging(r: HousekeepingReport): boolean {
  const closed = (d: DayEndResult | null) => !!d && d.notSeen + d.reviewsBackToReady + d.noShow > 0;
  return (
    r.rosterCreated > 0 ||
    Object.keys(r.caughtUp).length > 0 ||
    closed(r.dayEnd) ||
    r.expiredMissed + r.expiredReviews + r.expiredReservations > 0 ||
    r.errors.length > 0
  );
}

/**
 * Runs a tick now (catch-up after a restart) and then every `intervalMs`. A tick is
 * skipped while the previous one is still running. Returns `stop()`.
 */
export function startHousekeeping(
  opts: { intervalMs?: number; now?: () => Date; log?: (msg: string) => void } = {},
): () => void {
  const intervalMs = opts.intervalMs ?? HOUSEKEEPING_INTERVAL_MS;
  const getNow = opts.now ?? clockNow;
  const log = opts.log ?? ((m: string) => console.log(m));
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await runHousekeeping(getNow());
      if (worthLogging(r)) log(`housekeeping: ${JSON.stringify(r)}`);
    } catch (err) {
      log(`housekeeping failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
