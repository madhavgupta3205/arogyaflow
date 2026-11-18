import { describe, expect, it } from 'vitest';
import type { TvCall, TvColumn } from '@/api/types';
import {
  CATCH_UP_MS,
  clockOffsetMs,
  createCallAnnouncer,
  FRESH_CALL_MS,
  isFresh,
  isHighlighted,
  parseDeptFilter,
  tickerItems,
} from './tv';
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

describe('clock gap from the Date header', () => {
  const sent = Date.parse('2026-11-18T05:00:00.000Z');
  it('server ahead / behind by whole minutes', () => {
    // TV clock 2 min slow: server says 05:02:00 while the TV thinks 05:00:00.
    expect(clockOffsetMs('Wed, 18 Nov 2026 05:02:00 GMT', sent, sent + 100)).toBe(120_450);
    expect(clockOffsetMs('Wed, 18 Nov 2026 04:58:00 GMT', sent, sent)).toBe(-119_500);
  });
  it('under a second is noise; missing or bad header is 0', () => {
    expect(clockOffsetMs('Wed, 18 Nov 2026 05:00:00 GMT', sent, sent + 200)).toBe(0);
    expect(clockOffsetMs(null, sent, sent)).toBe(0);
    expect(clockOffsetMs('nope', sent, sent)).toBe(0);
  });
});

describe('isHighlighted (10 s, clock gap corrected, also from the live event)', () => {
  const server = Date.parse('2026-11-18T05:00:00Z');
  const call = { token: 'M-043', calledAt: new Date(server - 3_000).toISOString() };
  it('a TV clock 2 min slow still highlights a 3 s old call once corrected', () => {
    const tvNow = server - 120_000;
    expect(isFresh(call.calledAt, new Date(tvNow))).toBe(false); // the old bug
    expect(isHighlighted(call, tvNow, 120_000, undefined)).toBe(true);
    expect(isHighlighted(call, tvNow + 8_000, 120_000, undefined)).toBe(false);
  });
  it('a TV clock 2 min fast too', () => {
    expect(isHighlighted(call, server + 120_000, -120_000, undefined)).toBe(true);
  });
  it('the live event starts 10 s even with no offset known', () => {
    const tvNow = server - 120_000; // uncorrected
    const live = { token: 'M-043', receivedAt: tvNow - 1_000 };
    expect(isHighlighted(call, tvNow, 0, live)).toBe(true);
    expect(isHighlighted(call, tvNow + 9_500, 0, live)).toBe(false);
    expect(isHighlighted(call, tvNow, 0, { ...live, token: 'M-044' })).toBe(false);
    expect(isHighlighted(undefined, tvNow, 0, live)).toBe(false);
  });
});

describe('createCallAnnouncer (live + catch-up after reconnect)', () => {
  const t0 = Date.parse('2026-11-18T05:00:00Z');
  const tc = (token: string, at: number, roomCode = '102'): TvCall => ({
    token,
    lane: 'NEW',
    roomCode,
    roomName: `Room ${roomCode}`,
    roomNameHi: `कमरा ${roomCode}`,
    calledAt: new Date(at).toISOString(),
  });
  const col = (lastCalls: TvCall[], dept: TvColumn['dept'] = 'M'): TvColumn => ({
    dept,
    name: 'Medicine',
    nameHi: 'मेडिसिन',
    lastCalls,
    nextUrgent: [],
    nextGeneral: [],
    nextReview: [],
    onBreak: false,
  });

  it('first load reads nothing out', () => {
    const a = createCallAnnouncer();
    expect(a.board([col([tc('M-002', t0 - 5_000), tc('M-001', t0 - 20_000)])], t0)).toEqual([]);
  });

  it('a live call is spoken once: the refetch it causes does not repeat it', () => {
    const a = createCallAnnouncer();
    a.board([col([])], t0);
    expect(a.live({ dept: 'M', token: 'M-043', roomCode: '102' }, t0 + 300)).toBe(true);
    expect(a.board([col([tc('M-043', t0)])], t0 + 500)).toEqual([]);
    expect(a.board([col([tc('M-043', t0)])], t0 + 9_000)).toEqual([]);
  });

  it('refetch before the live event: spoken from the board, the event is then skipped', () => {
    const a = createCallAnnouncer();
    a.board([col([])], t0);
    expect(a.board([col([tc('M-043', t0)])], t0 + 200)).toEqual([
      { dept: 'M', token: 'M-043', roomCode: '102' },
    ]);
    expect(a.live({ dept: 'M', token: 'M-043', roomCode: '102' }, t0 + 400)).toBe(false);
  });

  it('after a reconnect, calls missed in the last 60 s are spoken oldest first', () => {
    const a = createCallAnnouncer();
    a.board([col([tc('M-001', t0)]), col([tc('O-001', t0)], 'O')], t0);
    const back = t0 + 120_000;
    const missed = a.board(
      [
        col([tc('M-004', back - 5_000), tc('M-003', back - 30_000), tc('M-002', back - 90_000)]),
        col([tc('O-002', back - 20_000), tc('O-001', t0)], 'O'),
      ],
      back,
    );
    expect(missed.map((c) => c.token)).toEqual(['M-003', 'O-002', 'M-004']); // M-002 > 60 s
    expect(CATCH_UP_MS).toBe(60_000);
    // Data changes again (a queue update): nothing new to say.
    expect(
      a.board([col([tc('M-004', back - 5_000), tc('M-003', back - 30_000)])], back + 2_000),
    ).toEqual([]);
  });

  it('a call older than the last announced one in that dept is not spoken', () => {
    const a = createCallAnnouncer();
    a.board([col([])], t0);
    a.board([col([tc('M-010', t0 + 10_000)])], t0 + 10_000);
    expect(
      a.board([col([tc('M-010', t0 + 10_000), tc('M-009', t0 + 5_000)])], t0 + 12_000),
    ).toEqual([]);
  });

  it('the same token called again later (rejoin) is spoken again', () => {
    const a = createCallAnnouncer();
    a.board([col([])], t0);
    expect(a.live({ dept: 'M', token: 'M-043', roomCode: '102' }, t0)).toBe(true);
    a.board([col([tc('M-043', t0)])], t0 + 500);
    expect(a.live({ dept: 'M', token: 'M-043', roomCode: '104' }, t0 + 40_000)).toBe(true);
  });
});
