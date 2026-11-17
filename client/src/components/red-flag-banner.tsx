import * as React from 'react';
import { TriangleAlertIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// arogya-ui §4: full width, red-600 background, white text, the reasons listed,
// two clear buttons. It is the only loud element in the app.
// Labels are from PRD §8.9. "Keep in OPD" needs a reason before it can be confirmed.

const RED_FLAG_LABELS = {
  title: 'Red flag: possible emergency',
  emergency: 'Sent to Emergency (E-1)',
  keepInOpd: 'Not an emergency — keep in OPD',
  reasonLabel: 'Reason for keeping in OPD',
  reasonHelper: 'Required. Saved in the audit log.',
  confirm: 'Keep in OPD',
  cancel: 'Cancel',
} as const;

interface RedFlagBannerProps {
  reasons: string[];
  onEmergency?: () => void;
  onKeepInOpd?: (reason: string) => void;
  busy?: boolean;
  /** Start with the reason field open (used by the styleguide). */
  defaultReasonOpen?: boolean;
  className?: string;
}

export function RedFlagBanner({
  reasons,
  onEmergency,
  onKeepInOpd,
  busy = false,
  defaultReasonOpen = false,
  className,
}: RedFlagBannerProps) {
  const [reasonOpen, setReasonOpen] = React.useState(defaultReasonOpen);
  const [reason, setReason] = React.useState('');
  const reasonId = React.useId();
  const trimmed = reason.trim();

  return (
    <section
      role="alert"
      aria-labelledby={`${reasonId}-title`}
      className={cn('w-full rounded-md bg-redflag-bg px-5 py-4 text-redflag-fg', className)}
    >
      <div className="flex items-start gap-3">
        <TriangleAlertIcon
          className="mt-0.5 size-5 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <h2 id={`${reasonId}-title`} className="text-title font-semibold">
            {RED_FLAG_LABELS.title}
          </h2>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-base break-words">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>

          {reasonOpen ? (
            <form
              className="mt-4 flex flex-col gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (trimmed) onKeepInOpd?.(trimmed);
              }}
            >
              <label htmlFor={reasonId} className="text-base font-semibold">
                {RED_FLAG_LABELS.reasonLabel}
              </label>
              <input
                id={reasonId}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-describedby={`${reasonId}-help`}
                autoFocus={!defaultReasonOpen}
                className="h-9 w-full max-w-[560px] rounded-md border border-redflag-fg bg-surface px-3 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-redflag-fg focus-visible:ring-offset-2 focus-visible:ring-offset-redflag-bg"
              />
              <p id={`${reasonId}-help`} className="text-xs">
                {RED_FLAG_LABELS.reasonHelper}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="submit"
                  disabled={!trimmed || busy}
                  className="h-auto min-h-9 max-w-full py-2 whitespace-normal bg-redflag-fg text-left text-redflag-action-fg hover:bg-surface-subtle focus-visible:ring-redflag-fg focus-visible:ring-offset-redflag-bg"
                >
                  {RED_FLAG_LABELS.confirm}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setReasonOpen(false);
                    setReason('');
                  }}
                  className="text-redflag-fg hover:bg-redflag-fg/15 focus-visible:ring-redflag-fg focus-visible:ring-offset-redflag-bg"
                >
                  {RED_FLAG_LABELS.cancel}
                </Button>
              </div>
            </form>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                onClick={onEmergency}
                disabled={busy}
                className="h-auto min-h-9 max-w-full py-2 whitespace-normal bg-redflag-fg text-left text-redflag-action-fg hover:bg-surface-subtle focus-visible:ring-redflag-fg focus-visible:ring-offset-redflag-bg"
              >
                {RED_FLAG_LABELS.emergency}
              </Button>
              <Button
                variant="outline"
                onClick={() => setReasonOpen(true)}
                disabled={busy}
                className="h-auto min-h-9 max-w-full py-2 whitespace-normal border-redflag-fg bg-transparent text-left text-redflag-fg hover:bg-redflag-fg/15 focus-visible:ring-redflag-fg focus-visible:ring-offset-redflag-bg"
              >
                {RED_FLAG_LABELS.keepInOpd}
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
