import * as React from 'react';
import en from '@/i18n/en.json';
import { BANDS, type Band } from '@/lib/domain';
import { cn } from '@/lib/utils';

// §8.9 band selector: three buttons as a radio group (arrow keys move, Space/Enter picks).
// The selected band takes its chip colours; the suggested band is marked in text.
// `value` null = nothing chosen yet (§8.8 LOW confidence): the first band takes the Tab stop.

const SELECTED: Record<Band, string> = {
  URGENT: 'border-band-urgent-fg bg-band-urgent-bg text-band-urgent-fg',
  PRIORITY: 'border-band-priority-fg bg-band-priority-bg text-band-priority-fg',
  ROUTINE: 'border-band-routine-fg bg-band-routine-bg text-band-routine-fg',
};

interface BandSelectorProps {
  value: Band | null;
  onChange: (band: Band) => void;
  suggested?: Band | undefined;
  disabled?: boolean;
  /** Accessible name of the group. */
  label: string;
  id?: string;
  className?: string;
  /** Marks the group invalid (e.g. Confirm with no band chosen). */
  invalid?: boolean;
  /** id of the error text under the group. */
  describedBy?: string | undefined;
}

export const BandSelector = React.forwardRef<HTMLDivElement, BandSelectorProps>(
  function BandSelector(
    { value, onChange, suggested, disabled, label, id, className, invalid, describedBy },
    ref,
  ) {
    const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
    const move = (from: number, delta: number) => {
      const next = (from + delta + BANDS.length) % BANDS.length;
      onChange(BANDS[next]!);
      refs.current[next]?.focus();
    };
    return (
      <div
        ref={ref}
        id={id}
        role="radiogroup"
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cn('grid grid-cols-3 gap-2', className)}
      >
        {BANDS.map((b, i) => {
          const checked = b === value;
          return (
            <button
              key={b}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked || (value === null && i === 0) ? 0 : -1}
              disabled={disabled}
              data-band={b}
              onClick={() => onChange(b)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  move(i, 1);
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  move(i, -1);
                }
              }}
              className={cn(
                'flex h-auto min-h-9 cursor-pointer flex-col items-center justify-center rounded-md border px-2 py-1.5 text-base font-semibold transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
                checked
                  ? SELECTED[b]
                  : 'border-input bg-surface text-foreground hover:bg-row-hover',
              )}
            >
              <span className="text-2xs tracking-chip uppercase">{en.domain.band[b]}</span>
              {suggested === b ? (
                <span className="text-xs font-normal">
                  {en.staff.register.result.suggestedMark}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    );
  },
);
