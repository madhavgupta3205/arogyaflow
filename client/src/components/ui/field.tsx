import * as React from 'react';
import { Slot } from 'radix-ui';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

// arogya-ui §4 forms: label above the control, 12 px helper or error text below.
// The single child control gets id, aria-invalid and aria-describedby wired.

interface FieldProps {
  label: React.ReactNode;
  helper?: React.ReactNode;
  error?: React.ReactNode;
  /** Optional suffix shown after the label, e.g. "(optional)". */
  hint?: React.ReactNode;
  className?: string;
  id?: string;
  children: React.ReactElement;
}

function Field({ label, helper, error, hint, className, id, children }: FieldProps) {
  const autoId = React.useId();
  const controlId = id ?? autoId;
  const messageId = `${controlId}-message`;
  const message = error ?? helper;

  return (
    <div data-slot="field" className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={controlId}>
        {label}
        {hint ? <span className="font-normal text-muted-foreground">{hint}</span> : null}
      </Label>
      <Slot.Root
        id={controlId}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
      >
        {children}
      </Slot.Root>
      {message ? (
        <p
          id={messageId}
          className={cn('text-xs', error ? 'text-error-text' : 'text-muted-foreground')}
          role={error ? 'alert' : undefined}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

export { Field };
