// Prompt 9 review: timed-out / errored calls count as the full call timeout; the model
// choice rule (2026-11-20) and the CSV reader used by `--merge`.
import { describe, expect, it } from 'vitest';
import { countedMs, latencyStats, parseCsv, quantile, recommend } from './stats.js';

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

describe('recommend (LLM red-flag recall first)', () => {
  const run = (
    model: string,
    llmRedFlagRecallPct: number,
    pipelineSymptomExactPct: number,
    o: Partial<{ symptomF1: number; medianMs: number; p95Ms: number }> = {},
  ) => ({
    model,
    llmRedFlagRecallPct,
    pipelineSymptomExactPct,
    symptomF1: 0.8,
    medianMs: 2000,
    p95Ms: 3000,
    ...o,
  });
  const limits = { maxMedianMs: 3000, maxP95Ms: 6000, exclude: ['keywords only'] };

  it('the 2026-11-20 numbers pick llama3.2:3b · vocab', () => {
    const runs = [
      run('keywords only', 100, 100, { medianMs: 0, p95Ms: 3 }),
      run('qwen2.5:3b · vocab', 50, 83.3, { symptomF1: 0.9 }), // best symptoms, weak red flags
      run('llama3.2:3b · plain', 100, 63.3, { symptomF1: 0.79 }),
      run('llama3.2:3b · vocab', 100, 70, { symptomF1: 0.83 }),
      run('phi3:mini · vocab', 100, 90, { medianMs: 3100 }), // too slow
    ];
    const { pick, eligible } = recommend(runs, limits);
    expect(pick?.model).toBe('llama3.2:3b · vocab');
    expect(eligible.map((s) => s.model)).not.toContain('phi3:mini · vocab');
    expect(eligible.map((s) => s.model)).not.toContain('keywords only');
  });

  it('ties go to F1, then the lower p95; none within limits → null', () => {
    expect(
      recommend(
        [run('a', 100, 70, { symptomF1: 0.7 }), run('b', 100, 70, { symptomF1: 0.8 })],
        limits,
      ).pick?.model,
    ).toBe('b');
    expect(
      recommend([run('a', 100, 70, { p95Ms: 4000 }), run('b', 100, 70, { p95Ms: 3500 })], limits)
        .pick?.model,
    ).toBe('b');
    expect(recommend([run('a', 100, 70, { p95Ms: 7000 })], limits).pick).toBeNull();
  });
});

describe('parseCsv', () => {
  it('reads quoted fields, doubled quotes and empty cells', () => {
    expect(parseCsv('a,b,c\n"x, y","say ""hi""",\n1,,3\n')).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', ''],
      ['1', '', '3'],
    ]);
  });
});
