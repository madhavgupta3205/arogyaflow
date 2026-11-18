import { useNow } from '@/hooks/use-socket';
import { formatElapsed } from '@/lib/format';
import { cn } from '@/lib/utils';

// §7.4 / §11.3 "timer since call": mm:ss (h:mm:ss past an hour), Plex Mono, tabular.
// Counts up from `since`; no forced minimum before Not here.

export function ElapsedTimer({
  since,
  className,
  label,
}: {
  since: string | Date;
  className?: string;
  /** Accessible name, e.g. "Since call". */
  label?: string;
}) {
  const now = useNow(1000);
  const text = formatElapsed(now.getTime() - new Date(since).getTime());
  return (
    <time
      dateTime={new Date(since).toISOString()}
      aria-label={label ? `${label} ${text}` : undefined}
      className={cn('font-mono font-semibold tabular-nums', className)}
      data-testid="elapsed-timer"
    >
      {text}
    </time>
  );
}
