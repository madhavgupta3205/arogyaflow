import * as React from 'react';
import { cn } from '@/lib/utils';

// Static block; no shimmer or pulse (arogya-ui §1 motion rule).
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('rounded-sm bg-muted', className)}
      {...props}
    />
  );
}

export { Skeleton };
