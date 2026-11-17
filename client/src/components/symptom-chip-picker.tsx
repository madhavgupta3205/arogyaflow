import * as React from 'react';
import { CheckIcon } from 'lucide-react';
import en from '@/i18n/en.json';
import hi from '@/i18n/hi.json';
import { CHIP_KEYS, type ChipKey } from '@/lib/domain';
import { cn } from '@/lib/utils';

// §8.3 symptom chips: toggle buttons (aria-pressed) with the English label and the
// Hindi label below it, so staff can point at the Hindi with the patient.
// Keyboard (§11.2a): one Tab stop for the whole group; arrow keys move, Space toggles.

interface SymptomChipPickerProps {
  value: readonly ChipKey[];
  onChange: (next: ChipKey[]) => void;
  labelledBy: string;
  describedBy?: string;
  invalid?: boolean;
  disabled?: boolean;
}

export function SymptomChipPicker({
  value,
  onChange,
  labelledBy,
  describedBy,
  invalid,
  disabled,
}: SymptomChipPickerProps) {
  const toggle = (k: ChipKey) =>
    onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  const [active, setActive] = React.useState(0);
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const focusAt = (i: number) => {
    const n = (i + CHIP_KEYS.length) % CHIP_KEYS.length;
    setActive(n);
    refs.current[n]?.focus();
  };
  /** Chips per visual row, for Up/Down. */
  const perRow = () => {
    const first = refs.current[0]?.offsetTop;
    const idx = refs.current.findIndex((el) => el && el.offsetTop !== first);
    return idx > 0 ? idx : 1;
  };
  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={invalid ? true : undefined}
      className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-1.5"
    >
      {CHIP_KEYS.map((k, i) => {
        const on = value.includes(k);
        return (
          <button
            key={k}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            aria-pressed={on}
            tabIndex={i === active ? 0 : -1}
            onFocus={() => setActive(i)}
            onKeyDown={(e) => {
              const moves: Record<string, number> = {
                ArrowRight: 1,
                ArrowLeft: -1,
                ArrowDown: perRow(),
                ArrowUp: -perRow(),
              };
              if (e.key in moves) {
                e.preventDefault();
                focusAt(i + moves[e.key]!);
              } else if (e.key === 'Home') {
                e.preventDefault();
                focusAt(0);
              } else if (e.key === 'End') {
                e.preventDefault();
                focusAt(CHIP_KEYS.length - 1);
              }
            }}
            disabled={disabled}
            data-chip={k}
            onClick={() => toggle(k)}
            className={cn(
              'flex min-h-11 cursor-pointer flex-col items-start justify-center rounded-md border px-2 py-1 text-left transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
              on
                ? 'border-foreground bg-muted text-foreground ring-1 ring-foreground ring-inset'
                : 'border-input bg-surface text-foreground hover:bg-row-hover',
              invalid && !on && 'border-error-text',
            )}
          >
            <span className="flex w-full items-start gap-1 text-table leading-4 font-semibold">
              <span className="min-w-0 flex-1">{en.chips[k]}</span>
              {on ? (
                <CheckIcon className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
              ) : null}
            </span>
            <span lang="hi" className="text-xs leading-4 text-muted-foreground">
              {hi.chips[k]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
