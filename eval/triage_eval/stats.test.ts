// Prompt 9 review: timed-out / errored calls count as the full call timeout.
import { describe, expect, it } from 'vitest';
import { countedMs, latencyStats, quantile } from './stats.js';

const T = 30_000;
const ok = (ms: number) => ({ outcome: 'ok' as const, ms });

describe('benchmark latency stats', () => {
  it('a timeout or HTTP error counts as the full call timeout, not as fast', () => {
    expect(countedMs({ outcome: 'timeout', ms: null }, T)).toBe(T);
    expect(countedMs({ outcome: 'http_error', ms: 12 }, T)).toBe(T);
    expect(countedMs({ outcome: 'invalid_json', ms: 2100 }, T)).toBe(2100);
  });

  it('errors move the median, p95 and the > 3 s / > 6 s shares', () => {
    // 6 fast calls + 4 timeouts. Before the fix the timeouts fell back to ~0 ms, which
    // gave median 1050 ms, p95 1455 ms and only 0% over 3 s.
    const rows = [
      ...[1000, 1100, 1200, 1300, 1400, 1500].map(ok),
      ...Array.from({ length: 4 }, () => ({ outcome: 'timeout' as const, ms: null })),
    ];
    expect(latencyStats(rows, T)).toEqual({
      errors: 4,
      medianMs: 1450,
      p95Ms: T,
      over3sPct: 40,
      over6sPct: 40,
    });
    expect(latencyStats(rows.slice(0, 6), T)).toMatchObject({ errors: 0, medianMs: 1250 });
  });

  it('quantile interpolates and is NaN when empty', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(3); // 2.5 rounded
    expect(quantile([], 0.5)).toBeNaN();
  });
});
