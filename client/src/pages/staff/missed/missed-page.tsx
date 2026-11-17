import { useQueries } from '@tanstack/react-query';
import { apiFetch, errorMessage } from '@/api/client';
import { useRejoin, useSettings } from '@/api/queries';
import type { MissedRow, QueueView } from '@/api/types';
import { LaneChip } from '@/components/chips';
import { Countdown } from '@/components/countdown';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableEmptyRow,
  TableErrorRow,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeletonRows,
} from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import { useNow } from '@/hooks/use-socket';
import { useStaffT } from '@/i18n/use-staff-t';
import { DEPT_CODES } from '@/lib/domain';
import { formatClock } from '@/lib/format';
import { rejoinState } from '@/lib/rejoin';
import { qk } from '@/lib/socket-invalidation';

// §11.2d Missed: token, name, dept, lane, missed at, time left (countdown). Rejoin is
// disabled after the window or once already rejoined (§7.4, maxRejoins).

const COLS = 7;

export default function MissedPage() {
  const t = useStaffT();
  const now = useNow(1000);
  const settings = useSettings();
  const rejoin = useRejoin();
  const queues = useQueries({
    queries: DEPT_CODES.map((d) => ({
      queryKey: qk.queue(d),
      queryFn: () => apiFetch<QueueView>(`/queues/${d}`),
      refetchInterval: 60_000,
      retry: 2,
      retryDelay: 3000,
    })),
  });
  const pending = queues.some((q) => q.isPending);
  const failed = queues.find((q) => q.isError && !q.data);
  const rows: (MissedRow & { dept: string })[] = queues
    .flatMap((q) => (q.data ? q.data.missed.map((r) => ({ ...r, dept: q.data.dept })) : []))
    .sort((a, b) => new Date(a.missedAt ?? 0).getTime() - new Date(b.missedAt ?? 0).getTime());
  const maxRejoins = settings.data?.maxRejoins ?? 1;

  return (
    <div className="rounded-lg border border-border bg-surface">
      <Table aria-label={t('staff.titles.missed')}>
        <TableHeader>
          <TableRow>
            <TableHead className="w-20">{t('staff.missed.col.token')}</TableHead>
            <TableHead className="w-[35%]">{t('staff.missed.col.name')}</TableHead>
            <TableHead className="w-16">{t('staff.missed.col.dept')}</TableHead>
            <TableHead className="w-20">{t('staff.missed.col.lane')}</TableHead>
            <TableHead numeric className="w-24">
              {t('staff.missed.col.missedAt')}
            </TableHead>
            <TableHead numeric className="w-24">
              {t('staff.missed.col.timeLeft')}
            </TableHead>
            <TableHead className="w-48">{t('staff.missed.col.action')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pending ? (
            <TableSkeletonRows rows={3} columns={COLS} />
          ) : failed ? (
            <TableErrorRow
              columns={COLS}
              message={t('staff.missed.error')}
              onRetry={() => queues.forEach((q) => void q.refetch())}
            />
          ) : rows.length === 0 ? (
            <TableEmptyRow
              columns={COLS}
              title={t('staff.missed.empty')}
              detail={t('staff.missed.emptyDetail', {
                minutes: settings.data?.missedRejoinMinutes ?? 30,
              })}
            />
          ) : (
            rows.map((r) => {
              const state = rejoinState(r, now, maxRejoins);
              return (
                <TableRow key={r.id} data-testid="missed-row">
                  <TableCell className="font-mono font-semibold">
                    {r.token ?? t('common.dash')}
                  </TableCell>
                  <TableCell className="max-w-0">
                    <span className="block truncate" title={r.patient?.name}>
                      {r.patient?.name ?? t('common.dash')}
                    </span>
                  </TableCell>
                  <TableCell>{r.dept}</TableCell>
                  <TableCell>
                    <LaneChip lane={r.lane} />
                  </TableCell>
                  <TableCell numeric>{formatClock(r.missedAt)}</TableCell>
                  <TableCell numeric>
                    <Countdown deadline={r.rejoinDeadline} now={now} />
                  </TableCell>
                  <TableCell>
                    {state === 'OPEN' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={rejoin.isPending}
                        onClick={() =>
                          rejoin.mutate(r.id, {
                            onSuccess: () =>
                              toast({
                                title: t('staff.missed.rejoined', { token: r.token ?? '' }),
                                tone: 'success',
                              }),
                            onError: (err) =>
                              toast({
                                title: t('staff.missed.rejoinFailed'),
                                description: errorMessage(err),
                                tone: 'error',
                              }),
                          })
                        }
                      >
                        {rejoin.isPending && rejoin.variables === r.id
                          ? t('staff.missed.rejoining')
                          : t('staff.missed.rejoin')}
                      </Button>
                    ) : (
                      <span className="flex items-center gap-2">
                        <Button size="sm" variant="outline" disabled>
                          {t('staff.missed.rejoin')}
                        </Button>
                        <span className="text-xs text-muted-foreground">
                          {state === 'WINDOW_OVER'
                            ? t('staff.missed.windowOver')
                            : t('staff.missed.alreadyRejoined')}
                        </span>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}
