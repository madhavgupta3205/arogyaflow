import { CheckIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PublicVisitCard } from '@/api/types';
import { buildTimeline, formatStepTime, type Lang } from '@/lib/patient-status';
import { cn } from '@/lib/utils';

// §11.5 timeline: Registered → Waiting → Called → Consult → Tests → Reports ready →
// Review → Done. Completed steps are ticked with their times (date first if not today).

export function Timeline({ card, now, lang }: { card: PublicVisitCard; now: Date; lang: Lang }) {
  const { t } = useTranslation();
  const rows = buildTimeline(card);
  return (
    <section
      aria-labelledby="timeline-heading"
      className="rounded-lg border border-border bg-surface p-5"
    >
      <h2 id="timeline-heading" className="font-semibold">
        {t('patient.timeline.heading')}
      </h2>
      <ol data-testid="patient-timeline" className="mt-3 flex flex-col">
        {rows.map((r) => (
          <li
            key={r.step}
            data-state={r.state}
            className="flex min-h-10 items-center gap-3 border-b border-border py-2 last:border-b-0"
          >
            <span
              aria-hidden="true"
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full border',
                r.state === 'done' && 'border-success-fg bg-success-bg text-success-fg',
                r.state === 'current' && 'border-foreground bg-foreground text-background',
                (r.state === 'upcoming' || r.state === 'skipped') && 'border-border-strong',
              )}
            >
              {r.state === 'done' ? <CheckIcon className="size-4" strokeWidth={2} /> : null}
              {r.state === 'current' ? (
                <span className="size-2 rounded-full bg-background" />
              ) : null}
            </span>
            <span
              className={cn(
                'min-w-0 flex-1',
                r.state === 'current' && 'font-semibold',
                r.state === 'skipped' && 'text-muted-foreground',
                r.state === 'upcoming' && 'text-muted-foreground',
              )}
            >
              {t(`patient.timeline.step.${r.step}`)}
            </span>
            <span className="shrink-0 text-base text-muted-foreground tabular-nums">
              {r.at ? formatStepTime(r.at, now, lang) : t(`patient.timeline.state.${r.state}`)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
