import { MoreHorizontalIcon } from 'lucide-react';
import { errorMessage } from '@/api/client';
import { useCallNext, type useQueue } from '@/api/queries';
import type { QueueRow, RosterRow } from '@/api/types';
import { BandChip, TagChip, YoursChip } from '@/components/chips';
import { EmptyState, ErrorState, LoadingLines, Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toast';
import { useNow } from '@/hooks/use-socket';
import { useStaffT } from '@/i18n/use-staff-t';
import { callNextBlock, orderReviewLane, rosterStatusMap, type ReviewRow } from '@/lib/doctor';
import { formatClock } from '@/lib/format';
import { rowTags } from '@/lib/queue';
import { cn } from '@/lib/utils';

// §11.3 left panel: big Call next, the New lane (server's computed order, §7.2) and the
// Review lane (reserved-to-me first, "Yours"). Rows: token, name, age, band, tags,
// waited time and top reason. Row menu → Call specific (reason dialog).

export function QueuePanel({
  me,
  roster,
  queue,
  deptName,
  doctorName,
  onCallSpecific,
}: {
  me: RosterRow | null;
  /** Today's roster (all doctors): a reservation holds only while its doctor is on duty. */
  roster: readonly RosterRow[] | undefined;
  queue: ReturnType<typeof useQueue>;
  deptName: string;
  doctorName: (id: string) => string | null;
  onCallSpecific: (row: QueueRow) => void;
}) {
  const t = useStaffT();
  const now = useNow(30_000);
  const callNext = useCallNext();
  const block = callNextBlock(me);
  const view = queue.data;
  const reviews = view
    ? orderReviewLane(view.reviewLane, me?.doctorId ?? null, now, rosterStatusMap(roster))
    : [];

  function onCallNext() {
    callNext.mutate(undefined, {
      // A successful call needs no toast: the right panel switches to the CALLED state.
      onSuccess: (r) => {
        if ('empty' in r) toast({ title: r.message || t('doctor.queue.nobody') });
      },
      onError: (err) =>
        toast({
          title: t('doctor.queue.callFailed'),
          description: errorMessage(err),
          tone: 'error',
        }),
    });
  }

  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-10 border-b border-border bg-surface px-4 py-3">
        <Button
          className="h-12 w-full text-public"
          onClick={onCallNext}
          disabled={block !== null || callNext.isPending}
          aria-describedby={block ? 'call-next-block' : undefined}
          data-testid="call-next"
        >
          {callNext.isPending ? t('doctor.queue.calling') : t('doctor.queue.callNext')}
        </Button>
        {block ? (
          <p id="call-next-block" className="mt-1.5 text-xs text-muted-foreground">
            {t(`doctor.queue.block.${block}`)}
          </p>
        ) : null}
        {view?.counters.paused ? (
          <Notice tone="warning" className="mt-2">
            {t('doctor.queue.paused', { dept: deptName })}
          </Notice>
        ) : null}
      </div>

      <Lane
        lane="NEW"
        title={t('doctor.queue.newLane')}
        rows={view?.newLane ?? []}
        queue={queue}
        empty={t('doctor.queue.emptyNew', { dept: deptName })}
        canCall={block === null}
        onCallSpecific={onCallSpecific}
        doctorName={doctorName}
      />
      <Lane
        lane="REVIEW"
        title={t('doctor.queue.reviewLane')}
        rows={reviews}
        queue={queue}
        empty={t('doctor.queue.emptyReview', { dept: deptName })}
        canCall={block === null}
        onCallSpecific={onCallSpecific}
        doctorName={doctorName}
      />
    </div>
  );
}

function Lane({
  lane,
  title,
  rows,
  queue,
  empty,
  canCall,
  onCallSpecific,
  doctorName,
}: {
  lane: 'NEW' | 'REVIEW';
  title: string;
  rows: readonly (QueueRow | ReviewRow)[];
  queue: ReturnType<typeof useQueue>;
  empty: string;
  canCall: boolean;
  onCallSpecific: (row: QueueRow) => void;
  doctorName: (id: string) => string | null;
}) {
  const t = useStaffT();
  const id = `doctor-lane-${lane}`;
  return (
    <section aria-labelledby={id} data-testid={`doctor-lane-${lane}`}>
      <h2
        id={id}
        className="flex items-center gap-2 border-b border-border bg-surface-subtle px-4 py-2 text-base font-semibold"
      >
        {title}
        {queue.data ? (
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {rows.length}
          </span>
        ) : null}
      </h2>
      {queue.isPending ? (
        <LoadingLines lines={4} />
      ) : queue.isError && !queue.data ? (
        <ErrorState message={t('doctor.queue.error')} onRetry={() => void queue.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={empty} className="py-6" />
      ) : (
        <ul>
          {rows.map((r) => (
            <Row
              key={r.id}
              row={r}
              canCall={canCall}
              onCallSpecific={onCallSpecific}
              doctorName={doctorName}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({
  row,
  canCall,
  onCallSpecific,
  doctorName,
}: {
  row: QueueRow | ReviewRow;
  canCall: boolean;
  onCallSpecific: (row: QueueRow) => void;
  doctorName: (id: string) => string | null;
}) {
  const t = useStaffT();
  const token = row.token ?? t('common.dash');
  const yours = 'yours' in row && row.yours;
  const reservedForOther = 'reservedForOther' in row && row.reservedForOther;
  const otherName = row.preferredDoctorId ? doctorName(row.preferredDoctorId) : null;
  const tags = rowTags(row);
  return (
    <li
      data-testid="doctor-queue-row"
      data-token={row.token ?? ''}
      data-yours={yours ? 'true' : undefined}
      className={cn(
        'grid grid-cols-[64px_minmax(0,1fr)_auto] gap-x-2 border-b border-border px-4 py-2 transition-colors duration-150 hover:bg-row-hover',
      )}
    >
      <span className="pt-0.5 font-mono text-base font-semibold whitespace-nowrap">{token}</span>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-semibold" title={row.patient?.name}>
            {row.patient?.name ?? t('common.dash')}
          </span>
          {row.patient ? (
            <span className="shrink-0 text-table whitespace-nowrap text-muted-foreground">
              {t('doctor.queue.ageGender', {
                age: row.patient.age,
                gender: t(`domain.genderShort.${row.patient.gender}`),
              })}
            </span>
          ) : null}
          <BandChip band={row.band} />
          {yours ? <YoursChip /> : null}
        </div>
        {tags.length || row.topReason ? (
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            {tags.map((tag) => (
              <TagChip key={tag} tag={tag} />
            ))}
            {row.topReason ? (
              <span className="truncate text-table text-muted-foreground" title={row.topReason}>
                {row.topReason}
              </span>
            ) : null}
          </div>
        ) : null}
        {reservedForOther && row.reviewReservedUntil ? (
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {otherName
              ? t('doctor.queue.reservedFor', {
                  name: otherName,
                  time: formatClock(row.reviewReservedUntil),
                })
              : t('doctor.queue.reservedForOther', { time: formatClock(row.reviewReservedUntil) })}
          </p>
        ) : null}
      </div>
      <div className="flex items-start gap-1">
        <span className="pt-0.5 text-table whitespace-nowrap tabular-nums">
          {t('common.minutes', { count: row.waitMinutes })}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="-my-1"
              aria-label={t('doctor.queue.rowMenu', { token })}
              title={t('doctor.queue.rowMenu', { token })}
            >
              <MoreHorizontalIcon strokeWidth={1.75} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem disabled={!canCall} onSelect={() => onCallSpecific(row)}>
              {t('doctor.queue.callSpecific')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
