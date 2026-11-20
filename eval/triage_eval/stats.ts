// Pure latency statistics for the triage benchmark (benchmark.ts), tested in stats.test.ts.
// Prompt 9 review: a timed-out or errored call counts as the full call timeout, so a model
// that fails can't look fast (before, such a row fell back to the pipeline's ~0 ms).

export type Outcome = 'ok' | 'invalid_json' | 'schema_invalid' | 'http_error' | 'timeout';

export const isCallError = (o: Outcome) => o === 'http_error' || o === 'timeout';

/** The latency a row counts for: its measured time, or `callTimeoutMs` for an error. */
export function countedMs(
  row: { outcome: Outcome; ms: number | null },
  callTimeoutMs: number,
): number {
  if (isCallError(row.outcome) || row.ms === null) return callTimeoutMs;
  return row.ms;
}

/** Linear-interpolated quantile, rounded to the ms; NaN for no values. */
export function quantile(xs: readonly number[], q: number): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return Math.round(s[lo]! + (s[hi]! - s[lo]!) * (pos - lo));
}

const pct = (a: number, b: number) => (b === 0 ? 0 : Math.round((1000 * a) / b) / 10);

export interface LatencyStats {
  errors: number;
  medianMs: number;
  p95Ms: number;
  over3sPct: number;
  over6sPct: number;
}

export function latencyStats(
  rows: readonly { outcome: Outcome; ms: number | null }[],
  callTimeoutMs: number,
): LatencyStats {
  const ms = rows.map((r) => countedMs(r, callTimeoutMs));
  return {
    errors: rows.filter((r) => isCallError(r.outcome)).length,
    medianMs: quantile(ms, 0.5),
    p95Ms: quantile(ms, 0.95),
    over3sPct: pct(ms.filter((x) => x > 3000).length, ms.length),
    over6sPct: pct(ms.filter((x) => x > 6000).length, ms.length),
  };
}
