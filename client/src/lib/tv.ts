// §11.6 TV board helpers (pure).
import { DEPT_CODES, type DeptCode } from './domain';

/** The newest call is highlighted for 10 s (arogya-ui §3). */
export const FRESH_CALL_MS = 10_000;
/** Footer ticker: one line every 8 s. */
export const TICKER_MS = 8_000;

/** True while a call is newer than `ms`. Computed from `calledAt`, so refetches don't reset it. */
export function isFresh(
  calledAt: string | Date | null | undefined,
  now: Date,
  ms = FRESH_CALL_MS,
): boolean {
  if (!calledAt) return false;
  const t = new Date(calledAt).getTime();
  if (!Number.isFinite(t)) return false;
  const age = now.getTime() - t;
  return age >= -2_000 && age < ms; // small negative: server clock slightly ahead
}

/** `?dept=M,O` → ['M','O'] (unknown codes dropped, order kept); missing/empty → all depts. */
export function parseDeptFilter(search: string): DeptCode[] {
  const raw = new URLSearchParams(search).get('dept');
  if (!raw) return [...DEPT_CODES];
  const codes = raw
    .split(',')
    .map((d) => d.trim().toUpperCase())
    .filter((d): d is DeptCode => (DEPT_CODES as readonly string[]).includes(d));
  const unique = [...new Set(codes)];
  return unique.length ? unique : [...DEPT_CODES];
}

export type TickerKey = 'tv.ticker.maxWait' | 'tv.ticker.interleave' | 'tv.ticker.confirmed';

export interface TickerItem {
  lang: 'en' | 'hi';
  key: TickerKey;
  values: Record<string, number>;
}

/** §11.6 footer lines, each in English then Hindi, with the numbers from Settings. */
export function tickerItems(s: { maxWaitMinutes: number; reviewInterleave: number }): TickerItem[] {
  const lines: { key: TickerKey; values: Record<string, number> }[] = [
    { key: 'tv.ticker.maxWait', values: { minutes: s.maxWaitMinutes } },
    { key: 'tv.ticker.interleave', values: { count: s.reviewInterleave } },
    { key: 'tv.ticker.confirmed', values: {} },
  ];
  return lines.flatMap((l) => [
    { lang: 'en' as const, ...l },
    { lang: 'hi' as const, ...l },
  ]);
}
