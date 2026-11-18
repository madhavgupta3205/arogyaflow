import { describe, expect, it } from 'vitest';
import { FRESH_CALL_MS, isFresh, parseDeptFilter, tickerItems } from './tv';
import { pushToast, MAX_TOASTS } from './toast-queue';

describe('isFresh (newest call highlighted for 10 s)', () => {
  const now = new Date('2026-11-18T05:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  it('true under 10 s, false after', () => {
    expect(FRESH_CALL_MS).toBe(10_000);
    expect(isFresh(ago(0), now)).toBe(true);
    expect(isFresh(ago(9_999), now)).toBe(true);
    expect(isFresh(ago(10_000), now)).toBe(false);
  });
  it('missing or bad dates are not fresh', () => {
    expect(isFresh(null, now)).toBe(false);
    expect(isFresh('nope', now)).toBe(false);
    expect(isFresh(ago(-60_000), now)).toBe(false); // far future
  });
});

describe('parseDeptFilter (?dept=M,O)', () => {
  it('keeps known codes in order, case-insensitive', () => {
    expect(parseDeptFilter('?dept=M,O')).toEqual(['M', 'O']);
    expect(parseDeptFilter('?dept=n, m')).toEqual(['N', 'M']);
    expect(parseDeptFilter('?dept=M,X,M')).toEqual(['M']);
  });
  it('missing, empty or all-unknown → all three', () => {
    expect(parseDeptFilter('')).toEqual(['M', 'O', 'N']);
    expect(parseDeptFilter('?dept=')).toEqual(['M', 'O', 'N']);
    expect(parseDeptFilter('?dept=X,Y')).toEqual(['M', 'O', 'N']);
  });
});

describe('tickerItems (§11.6 footer)', () => {
  it('three lines, each English then Hindi, numbers from Settings', () => {
    const items = tickerItems({ maxWaitMinutes: 75, reviewInterleave: 4 });
    expect(items.map((i) => `${i.key}:${i.lang}`)).toEqual([
      'tv.ticker.maxWait:en',
      'tv.ticker.maxWait:hi',
      'tv.ticker.interleave:en',
      'tv.ticker.interleave:hi',
      'tv.ticker.confirmed:en',
      'tv.ticker.confirmed:hi',
    ]);
    expect(items[0]!.values).toEqual({ minutes: 75 });
    expect(items[2]!.values).toEqual({ count: 4 });
  });
});

describe('pushToast (at most 2 toasts)', () => {
  it('keeps the newest two', () => {
    expect(MAX_TOASTS).toBe(2);
    let list: number[] = [];
    for (const n of [1, 2, 3, 4]) list = pushToast(list, n);
    expect(list).toEqual([3, 4]);
    expect(pushToast([], 1)).toEqual([1]);
  });
});
