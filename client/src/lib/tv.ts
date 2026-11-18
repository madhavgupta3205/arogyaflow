// §11.6 TV board helpers (pure).
import type { TvColumn } from '@/api/types';
import { DEPT_CODES, type DeptCode } from './domain';

/** The newest call is highlighted for 10 s (arogya-ui §3). */
export const FRESH_CALL_MS = 10_000;
/** Footer ticker: one line every 8 s. */
export const TICKER_MS = 8_000;

/**
 * True while a call is newer than `ms`. Computed from `calledAt`, so refetches don't reset
 * it. Pass the server's "now" (screen clock + clockOffsetMs) so a TV clock that is off
 * doesn't skip or stretch the highlight.
 */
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

// ---- Clock gap between the server and the TV ----

/**
 * How far the server clock is ahead of this screen (ms), from the response Date header and
 * the request's send/receive times. The header has whole seconds (truncated), so +500 ms is
 * its expected value; gaps under 1 s are noise and count as 0. Missing/bad header → 0.
 */
export function clockOffsetMs(
  dateHeader: string | null,
  sentAt: number,
  receivedAt: number,
): number {
  if (!dateHeader) return 0;
  const server = Date.parse(dateHeader);
  if (!Number.isFinite(server)) return 0;
  const offset = server + 500 - (sentAt + receivedAt) / 2;
  return Math.abs(offset) < 1_000 ? 0 : Math.round(offset);
}

/** A visit:called event seen live on this screen (local receive time). */
export interface LiveCall {
  token: string;
  receivedAt: number;
}

/**
 * The newest call is highlighted for 10 s from its `calledAt` on the server clock, and
 * also for 10 s from the moment its visit:called event reached this screen (so a wrong
 * TV clock or a slow refetch still shows it).
 */
export function isHighlighted(
  newest: { token: string; calledAt: string } | undefined,
  localNow: number,
  offsetMs: number,
  live: LiveCall | undefined,
  ms = FRESH_CALL_MS,
): boolean {
  if (!newest) return false;
  if (isFresh(newest.calledAt, new Date(localNow + offsetMs), ms)) return true;
  return !!live && live.token === newest.token && localNow - live.receivedAt < ms;
}

// ---- Voice: live calls + catch-up after a reconnect (§14.2, E25) ----

/** After a reconnect, calls newer than the last announced one are spoken if this recent. */
export const CATCH_UP_MS = 60_000;
/** A live event and a board row are the same call if their times are this close. */
export const SAME_CALL_MS = 15_000;

export interface Spoken {
  dept: DeptCode;
  token: string;
  roomCode: string;
}

export interface CallAnnouncer {
  /** A visit:called event (server-clock time). True → speak it. */
  live(call: Spoken, at: number): boolean;
  /** Fresh board data (server-clock time). Returns the missed calls to speak, oldest first. */
  board(cols: readonly TvColumn[], at: number): Spoken[];
}

/**
 * Decides what the TV says. Live events are spoken at once. When the board changes (every
 * refetch, including the one after a reconnect), any call newer than the last one this
 * screen announced for that dept, and at most CATCH_UP_MS old, is spoken too. Calls are
 * deduplicated by token + calledAt, so a live event and the refetch it causes speak once.
 * The first board load only records what's there (nothing old is read out).
 */
export function createCallAnnouncer(): CallAnnouncer {
  const known = new Map<string, { dept: DeptCode; token: string; at: number }>();
  const lastByDept = new Map<DeptCode, number>();
  let liveSeen: { dept: DeptCode; token: string; at: number }[] = [];
  let seeded = false;

  const close = (a: number, b: number) => Math.abs(a - b) <= SAME_CALL_MS;
  const remember = (dept: DeptCode, token: string, at: number) => {
    known.set(`${token}|${at}`, { dept, token, at });
    lastByDept.set(dept, Math.max(lastByDept.get(dept) ?? -Infinity, at));
  };

  return {
    live(call, at) {
      liveSeen = liveSeen.filter((l) => at - l.at <= 2 * CATCH_UP_MS);
      for (const k of known.values()) {
        if (k.dept === call.dept && k.token === call.token && close(k.at, at)) return false;
      }
      if (liveSeen.some((l) => l.dept === call.dept && l.token === call.token && close(l.at, at)))
        return false;
      liveSeen.push({ dept: call.dept, token: call.token, at });
      return true;
    },
    board(cols, at) {
      const out: (Spoken & { at: number })[] = [];
      for (const col of cols) {
        const since = lastByDept.get(col.dept) ?? -Infinity;
        for (const c of col.lastCalls) {
          const t = Date.parse(c.calledAt);
          if (!Number.isFinite(t) || known.has(`${c.token}|${t}`)) continue;
          const spokenLive = liveSeen.some(
            (l) => l.dept === col.dept && l.token === c.token && close(l.at, t),
          );
          if (seeded && !spokenLive && t > since && at - t <= CATCH_UP_MS) {
            out.push({ dept: col.dept, token: c.token, roomCode: c.roomCode, at: t });
          }
        }
        for (const c of col.lastCalls) {
          const t = Date.parse(c.calledAt);
          if (Number.isFinite(t)) remember(col.dept, c.token, t);
        }
      }
      seeded = true;
      return out
        .sort((a, b) => a.at - b.at)
        .map(({ dept, token, roomCode }) => ({ dept, token, roomCode }));
    },
  };
}
