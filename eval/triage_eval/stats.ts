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

export interface Rankable {
  model: string;
  llmRedFlagRecallPct: number;
  pipelineSymptomExactPct: number;
  symptomF1: number;
  medianMs: number;
  p95Ms: number;
}

/**
 * §8.7 model choice (decision 2026-11-20): among the runs within the latency limits, the
 * highest red-flag recall of the LLM itself, then pipeline symptom exact (what the rules
 * see), then F1, then the lower p95. The LLM is the safety net for red flags the keywords
 * miss, and a missed emergency is the costliest error.
 */
export function recommend<T extends Rankable>(
  summaries: readonly T[],
  o: { maxMedianMs: number; maxP95Ms: number; exclude: readonly string[] },
): { pick: T | null; eligible: T[] } {
  const eligible = summaries.filter(
    (s) => !o.exclude.includes(s.model) && s.medianMs <= o.maxMedianMs && s.p95Ms <= o.maxP95Ms,
  );
  const sorted = [...eligible].sort(
    (a, b) =>
      b.llmRedFlagRecallPct - a.llmRedFlagRecallPct ||
      b.pipelineSymptomExactPct - a.pipelineSymptomExactPct ||
      b.symptomF1 - a.symptomF1 ||
      a.p95Ms - b.p95Ms,
  );
  return { pick: sorted[0] ?? null, eligible };
}

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes, newlines in quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
