// §7.4 / §11.2d: can a missed patient rejoin now? Pure.

export type RejoinState = 'OPEN' | 'WINDOW_OVER' | 'ALREADY_REJOINED';

export function rejoinState(
  row: { rejoinCount: number; rejoinDeadline: string | Date | null },
  now: Date,
  maxRejoins: number,
): RejoinState {
  if (row.rejoinCount >= maxRejoins) return 'ALREADY_REJOINED';
  if (!row.rejoinDeadline) return 'WINDOW_OVER';
  return new Date(row.rejoinDeadline).getTime() > now.getTime() ? 'OPEN' : 'WINDOW_OVER';
}
