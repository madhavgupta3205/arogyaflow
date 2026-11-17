import * as React from 'react';
import { cn } from '@/lib/utils';

// A single-choice row of buttons (radio group) for short option lists such as gender,
// department, duration and severity: one Tab stop, arrow keys move and pick, so the
// Register form stays fast from the keyboard (§11.2a). Neutral selected state; the brand
// colour stays reserved for primary actions (arogya-ui §2).

export interface Choice<V extends string> {
  value: V;
  label: React.ReactNode;
  /** Optional second line (e.g. Hindi), smaller and muted. */
  sub?: React.ReactNode;
}

interface ChoiceGroupProps<V extends string> {
  options: readonly Choice<V>[];
  value: V | '';
  onChange: (v: V) => void;
  labelledBy: string;
  describedBy?: string | undefined;
  invalid?: boolean;
  disabled?: boolean;
  className?: string;
  name?: string;
}

export function ChoiceGroup<V extends string>({
  options,
  value,
  onChange,
  labelledBy,
  describedBy,
  invalid,
  disabled,
  className,
  name,
}: ChoiceGroupProps<V>) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const selected = options.findIndex((o) => o.value === value);
  const pick = (i: number) => {
    const o = options[(i + options.length) % options.length]!;
    onChange(o.value);
    refs.current[(i + options.length) % options.length]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={invalid ? true : undefined}
      data-name={name}
      className={cn('flex flex-wrap gap-1.5', className)}
    >
      {options.map((o, i) => {
        const checked = i === selected;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked || (selected === -1 && i === 0) ? 0 : -1}
            disabled={disabled}
            data-value={o.value}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                pick((selected === -1 ? -1 : i) + 1);
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                pick((selected === -1 ? 1 : i) - 1);
              } else if (e.key === ' ') {
                e.preventDefault();
                onChange(o.value);
              }
            }}
            className={cn(
              'inline-flex min-h-9 cursor-pointer flex-col items-start justify-center rounded-md border px-3 py-1 text-left text-base transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
              checked
                ? 'border-foreground bg-muted font-semibold text-foreground ring-1 ring-foreground ring-inset'
                : 'border-input bg-surface text-foreground hover:bg-row-hover',
              invalid && !checked && 'border-error-text',
            )}
          >
            <span>{o.label}</span>
            {o.sub ? (
              <span className="text-xs font-normal text-muted-foreground">{o.sub}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
