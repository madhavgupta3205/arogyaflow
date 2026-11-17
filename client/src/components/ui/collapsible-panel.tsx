import * as React from 'react';
import { Collapsible } from 'radix-ui';
import { ChevronRightIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

// A bordered region with a header button that shows/hides its body (8 px radius max,
// 1 px slate-200 border, no shadow: arogya-ui §2).

interface CollapsiblePanelProps {
  title: React.ReactNode;
  /** Right side of the header, e.g. a count. */
  meta?: React.ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children: React.ReactNode;
}

export function CollapsiblePanel({
  title,
  meta,
  open,
  defaultOpen,
  onOpenChange,
  className,
  children,
}: CollapsiblePanelProps) {
  return (
    <Collapsible.Root
      {...(open !== undefined ? { open } : {})}
      {...(defaultOpen !== undefined ? { defaultOpen } : {})}
      {...(onOpenChange ? { onOpenChange } : {})}
      className={cn('rounded-lg border border-border bg-surface', className)}
    >
      <Collapsible.Trigger className="group flex h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-4 text-left outline-none hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <ChevronRightIcon
          className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]:rotate-90"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span className="text-base font-semibold">{title}</span>
        {meta ? <span className="ml-auto text-xs text-muted-foreground">{meta}</span> : null}
      </Collapsible.Trigger>
      <Collapsible.Content className="border-t border-border data-[state=open]:animate-fade-in">
        {children}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
