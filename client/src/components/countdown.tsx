import { formatCountdown } from '@/lib/format';
import { cn } from '@/lib/utils';

/** mm:ss until `deadline`, tabular, no animation. Turns red-700 in the last 5 minutes. */
export function Countdown({
  deadline,
  now,
  className,
}: {
  deadline: string | Date | null;
  now: Date;
  className?: string;
}) {
  const ms = deadline ? new Date(deadline).getTime() - now.getTime() : 0;
  return (
    <span
      className={cn(
        'font-mono tabular-nums',
        ms <= 5 * 60_000 ? 'font-semibold text-error-text' : 'text-foreground',
        className,
      )}
    >
      {formatCountdown(ms)}
    </span>
  );
}
