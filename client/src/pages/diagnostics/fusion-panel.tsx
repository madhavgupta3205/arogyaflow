import { RotateCcwIcon } from 'lucide-react';
import { errorMessage } from '@/api/client';
import { useCompletedToday, useRunFusion } from '@/api/queries';
import { StatusChip } from '@/components/chips';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { formatClock } from '@/lib/format';
import { fusionRows } from '@/lib/fusion';

// §11.4 "After completing an MRI/PET pair: toast 'Fusion started' → status chip
// 'Fusion ready' or 'Fusion failed'" (Prompt 10). One row per visit from today's
// completed radiology list (§17 addition: `fusionStatus`). A FAILED row has
// "Try fusion again" (§17.8 lets the technician re-run, E21).

export function FusionPanel() {
  const t = useStaffT();
  const query = useCompletedToday('RADIOLOGY');
  const rows = fusionRows(query.data ?? []);
  const run = useRunFusion();

  function retry(visitId: string, token: string) {
    run.mutate(
      { visitId, token },
      {
        onError: (err) =>
          toast({
            title: t('diagnostics.fusion.retryFailed', { token }),
            description: errorMessage(err),
            tone: 'error',
          }),
      },
    );
  }

  return (
    <section
      aria-labelledby="fusion-heading"
      className="mx-4 rounded-lg border border-border bg-surface lg:mt-4 lg:ml-0"
      data-testid="fusion-panel"
    >
      <div className="border-b border-border px-4 py-2">
        <h2 id="fusion-heading" className="text-base font-semibold">
          {t('diagnostics.fusion.title')}
        </h2>
        <p className="text-xs text-muted-foreground">{t('diagnostics.fusion.caption')}</p>
      </div>
      {query.isPending ? (
        <div className="flex flex-col gap-2 px-4 py-3" aria-hidden>
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      ) : query.isError && !query.data ? (
        <div className="flex items-center gap-3 px-4 py-3" role="alert">
          <p className="min-w-0 flex-1 text-table text-error-text">
            {t('diagnostics.fusion.error')}
          </p>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t('common.retryNow')}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="px-4 py-3">
          <p className="text-table font-semibold">{t('diagnostics.fusion.empty')}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t('diagnostics.fusion.emptyDetail')}
          </p>
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((r) => (
            <li
              key={r.visitId}
              className="flex flex-col gap-1.5 px-4 py-2"
              data-testid="fusion-row"
              data-token={r.token}
              data-status={r.status}
            >
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="font-semibold whitespace-nowrap tabular-nums">{r.token}</span>
                <span className="min-w-0 flex-1 truncate" title={r.patientName ?? undefined}>
                  {r.patientName ?? '–'}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatClock(r.at)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip kind="fusion" status={r.status} data-testid="fusion-chip" />
                {r.status === 'FAILED' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={t('diagnostics.fusion.retryLabel', { token: r.token })}
                    disabled={run.isPending && run.variables?.visitId === r.visitId}
                    onClick={() => retry(r.visitId, r.token)}
                  >
                    <RotateCcwIcon strokeWidth={1.75} />
                    {run.isPending && run.variables?.visitId === r.visitId
                      ? t('diagnostics.fusion.retrying')
                      : t('diagnostics.fusion.retry')}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
