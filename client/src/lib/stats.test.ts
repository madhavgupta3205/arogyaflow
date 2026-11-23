import { describe, expect, it } from 'vitest';
import type { StatsBlock } from '@/api/types';
import { axisTicks, formatPct, formatWait, isEmptyDay, waitChartRows } from './stats';

const w = (called: number, avg: number | null, max: number | null) => ({
  called,
  avgMinutes: avg,
  maxMinutes: max,
});
const waits: StatsBlock['waits'] = {
  URGENT: w(2, 6.4, 9),
  PRIORITY: w(0, null, null),
  ROUTINE: w(5, 31, 58),
  REVIEW: w(1, 3, 3),
};

describe('stats helpers (§20.2)', () => {
  it('chart rows in the natural band order, Review last; nobody called → 0 with called 0', () => {
    const rows = waitChartRows({ waits });
    expect(rows.map((r) => [r.label, r.avg, r.called])).toEqual([
      ['Urgent', 6.4, 2],
      ['Priority', 0, 0],
      ['Routine', 31, 5],
      ['Review', 3, 1],
    ]);
  });
  it('axis: evenly spaced ticks on a clean step, the last one ≥ the longest bar', () => {
    expect(axisTicks(waitChartRows({ waits }))).toEqual({ max: 40, ticks: [0, 10, 20, 30, 40] });
    const small = { ...waits, ROUTINE: w(1, 2, 2), URGENT: w(1, 1, 1) };
    expect(axisTicks(waitChartRows({ waits: small }))).toEqual({ max: 5, ticks: [0, 5] });
    const long = { ...waits, ROUTINE: w(1, 88.4, 132) };
    expect(axisTicks(waitChartRows({ waits: long }))).toEqual({
      max: 100,
      ticks: [0, 20, 40, 60, 80, 100],
    });
    const huge = { ...waits, ROUTINE: w(1, 250, 300) };
    expect(axisTicks(waitChartRows({ waits: huge })).ticks).toEqual([0, 60, 120, 180, 240, 300]);
  });
  it('formats', () => {
    expect(formatWait(null)).toBe('–');
    expect(formatWait(0)).toBe('0 min');
    expect(formatWait(0.4)).toBe('<1 min');
    expect(formatWait(41.6)).toBe('42 min');
    expect(formatPct(null)).toBe('–');
    expect(formatPct(33.3)).toBe('33%');
  });
  it('empty day', () => {
    const zero = { registered: 0, seen: 0, waiting: 0, referred: 0, emergency: 0, noShows: 0 };
    expect(isEmptyDay({ counts: zero })).toBe(true);
    expect(isEmptyDay({ counts: { ...zero, waiting: 1 } })).toBe(false);
  });
});
