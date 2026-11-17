import * as React from 'react';
import en from '@/i18n/en.json';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CHANGE_REASONS, type ChangeReason } from '@/lib/domain';
import type { ReasonValue } from '@/lib/change-reason';
import { cn } from '@/lib/utils';

// §8.9: dropdown of "Observed condition", "Patient clarified", "Clinical judgement",
// "Other" (+ text). Label above, helper below (arogya-ui §4 forms).

interface ReasonPickerProps {
  value: ReasonValue;
  onChange: (v: ReasonValue) => void;
  label: string;
  helper?: string;
  error?: string | undefined;
  disabled?: boolean;
  className?: string;
}

export function ReasonPicker({
  value,
  onChange,
  label,
  helper = en.redFlag.reasonHelper,
  error,
  disabled,
  className,
}: ReasonPickerProps) {
  const id = React.useId();
  const otherRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (value.choice === 'OTHER') otherRef.current?.focus();
  }, [value.choice]);
  return (
    <div className={cn('flex flex-col gap-1.5', className)} data-slot="reason-picker">
      <label id={`${id}-label`} htmlFor={`${id}-trigger`} className="text-base font-semibold">
        {label}
      </label>
      <Select
        {...(value.choice ? { value: value.choice } : {})}
        onValueChange={(v) => onChange({ ...value, choice: v as ChangeReason })}
        {...(disabled ? { disabled } : {})}
      >
        <SelectTrigger
          id={`${id}-trigger`}
          aria-labelledby={`${id}-label`}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-msg`}
          className="max-w-[360px]"
        >
          <SelectValue placeholder={en.staff.register.deptPlaceholder} />
        </SelectTrigger>
        <SelectContent>
          {CHANGE_REASONS.map((r) => (
            <SelectItem key={r} value={r}>
              {en.domain.changeReason[r]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value.choice === 'OTHER' ? (
        <Input
          ref={otherRef}
          aria-label={en.domain.changeReason.OTHER}
          value={value.other}
          maxLength={400}
          onChange={(e) => onChange({ ...value, other: e.target.value })}
          disabled={disabled}
          className="max-w-[480px]"
        />
      ) : null}
      <p
        id={`${id}-msg`}
        className={cn('text-xs', error ? 'text-error-text' : 'text-muted-foreground')}
      >
        {error ?? helper}
      </p>
    </div>
  );
}
