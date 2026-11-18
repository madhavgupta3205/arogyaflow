// TanStack Query timing shared by the live lists. Pure constants, tested in Node.

/** Lists refetch on socket events (§15); this interval is only a safety net. */
export const LIVE_LIST = { refetchInterval: 60_000, retry: 2, retryDelay: 3000 } as const;

/** Check-in search results are a live list too (pending tests change under them). */
export const LIVE_SEARCH = { refetchInterval: LIVE_LIST.refetchInterval, retry: 1 } as const;

/** While /auth/me fails (not 401), check again this often ("Retrying…"). */
export const SESSION_RETRY_MS = 5000;

/** Only a 401 means the session is over; anything else is worth retrying. */
export function isUnauthorized(err: unknown): boolean {
  return (err as { status?: unknown } | null)?.status === 401;
}
