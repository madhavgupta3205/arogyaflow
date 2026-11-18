import { cn } from '@/lib/utils';

// A clearly labelled empty slot for a part built in a later prompt (Prompt 6: the fusion
// viewer, Prompt 10, and the case history summary, Prompt 12). Dashed slate border, a
// title and one line of plain text: no fake content, no illustration (arogya-ui §1).

export function ReservedSlot({
  title,
  detail,
  className,
  testId,
}: {
  title: string;
  detail: string;
  className?: string;
  testId?: string;
}) {
  return (
    <section
      aria-label={title}
      data-testid={testId}
      className={cn(
        'rounded-lg border border-dashed border-input bg-surface-subtle px-4 py-3',
        className,
      )}
    >
      <h3 className="text-base font-semibold text-muted-foreground">{title}</h3>
      <p className="mt-0.5 text-table text-muted-foreground">{detail}</p>
    </section>
  );
}
