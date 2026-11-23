// §20.2 Stats page helpers (pure): the bar-chart rows and number formats.
import type { StatsBlock, WaitGroup } from '@/api/types';
import { BAND_LABELS } from './domain';

export const WAIT_GROUPS: WaitGroup[] = ['URGENT', 'PRIORITY', 'ROUTINE', 'REVIEW'];

export const WAIT_GROUP_LABELS: Record<WaitGroup, string> = {
  URGENT: BAND_LABELS.URGENT,
  PRIORITY: BAND_LABELS.PRIORITY,
  ROUTINE: BAND_LABELS.ROUTINE,
  REVIEW: 'Review',
};

export interface WaitChartRow {
  group: WaitGroup;
  label: string;
  /** Average wait in minutes; 0 when nobody was called (then `called` is 0). */
  avg: number;
  max: number | null;
  called: number;
}

/** One row per group in a fixed order (natural order, never re-sorted). */
export function waitChartRows(s: Pick<StatsBlock, 'waits'>): WaitChartRow[] {
  return WAIT_GROUPS.map((g) => ({
    group: g,
    label: WAIT_GROUP_LABELS[g],
    avg: s.waits[g].avgMinutes ?? 0,
    max: s.waits[g].maxMinutes,
    called: s.waits[g].called,
  }));
}

/** Tick step for a maximum: 5, 10, 20, 30 or 60 min, so there are at most ~6 ticks. */
export function tickStep(top: number): number {
  return [5, 10, 20, 30, 60].find((s) => top / s <= 6) ?? Math.ceil(top / 6 / 60) * 60;
}

/** Clean axis: the maximum rounded up to a whole step, and evenly spaced ticks. */
export function axisTicks(rows: readonly WaitChartRow[]): { max: number; ticks: number[] } {
  const top = Math.max(5, ...rows.map((r) => r.avg));
  const step = tickStep(top);
  const max = Math.ceil(top / step) * step;
  return { max, ticks: Array.from({ length: max / step + 1 }, (_, i) => i * step) };
}

/** "62%" / "–" */
export function formatPct(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(n) ? '–' : `${Math.round(n)}%`;
}

/** "12 min", "<1 min" or "–" (nobody yet). */
export function formatWait(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  if (n > 0 && n < 1) return '<1 min';
  return `${Math.round(n)} min`;
}

/** True when nothing happened today in this view (the page shows its empty state). */
export function isEmptyDay(s: Pick<StatsBlock, 'counts'>): boolean {
  const c = s.counts;
  return c.registered + c.seen + c.waiting + c.referred + c.emergency + c.noShows === 0;
}
