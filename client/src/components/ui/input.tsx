import * as React from 'react';
import { cn } from '@/lib/utils';

const inputClass =
  'flex h-9 w-full min-w-0 rounded-md border border-input bg-surface px-3 text-base text-foreground transition-colors duration-150 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-error-text aria-invalid:focus-visible:ring-error-text/25 file:border-0 file:bg-transparent file:text-base file:font-semibold';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return <input type={type} data-slot="input" className={cn(inputClass, className)} {...props} />;
}

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(inputClass, 'h-auto min-h-20 py-2 leading-5', className)}
      {...props}
    />
  );
}

export { Input, Textarea };
