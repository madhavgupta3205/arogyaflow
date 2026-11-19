import * as React from 'react';
import en from '@/i18n/en.json';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

// Non-table empty / loading / error blocks, same copy style as TableEmptyRow and
// TableErrorRow (arogya-ui §4: real states with specific copy).

export function EmptyState({
  title,
  detail,
  className,
}: {
  title: React.ReactNode;
  detail?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('px-4 py-8 text-center', className)}>
      <p className="text-base font-semibold">{title}</p>
      {detail ? <p className="mt-1 text-table text-muted-foreground">{detail}</p> : null}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  actions,
  className,
}: {
  message: React.ReactNode;
  onRetry?: () => void;
  /** Extra buttons after Retry (secondary/ghost). */
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('px-4 py-8 text-center', className)}>
      <p role="alert" className="text-base text-error-text">
        {message}
      </p>
      {onRetry || actions ? (
        <div className="mt-2 flex items-center justify-center gap-2">
          {onRetry ? (
            <Button variant="outline" size="sm" onClick={onRetry}>
              {en.common.retryNow}
            </Button>
          ) : null}
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export function LoadingLines({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2 p-4', className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn('h-3', i % 2 ? 'w-2/3' : 'w-full')} />
      ))}
      <span className="sr-only">{en.common.loading}</span>
    </div>
  );
}

/** Inline banner for a warning above a form (amber-100 / amber-900, arogya-ui §2). */
export function Notice({
  tone = 'warning',
  title,
  children,
  className,
  'data-testid': testId,
}: {
  tone?: 'warning' | 'info' | 'error';
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}) {
  return (
    <div
      data-testid={testId}
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-md border px-3 py-2 text-base',
        tone === 'warning' && 'border-status-attention-border bg-warning-bg text-warning-fg',
        tone === 'info' && 'border-border bg-surface-subtle text-foreground',
        tone === 'error' && 'border-status-danger-border bg-status-danger-bg text-error-text',
        className,
      )}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div className={cn(title && 'mt-0.5')}>{children}</div> : null}
    </div>
  );
}
