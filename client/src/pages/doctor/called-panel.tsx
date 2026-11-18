import { errorMessage } from '@/api/client';
import { useSettings, useVisitAction } from '@/api/queries';
import type { Patient, RosterRow, Visit } from '@/api/types';
import { BandChip, LaneChip, StatusChip } from '@/components/chips';
import { ElapsedTimer } from '@/components/elapsed-timer';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { formatClock } from '@/lib/format';
import { visitToken } from '@/lib/doctor';

// §11.3 CALLED state: token, name, room, timer since call; Start consult (T4/T14) and
// Not here (T5). No forced minimum before Not here (§7.4).

export function CalledPanel({
  visit,
  patient,
  me,
}: {
  visit: Visit;
  patient: Patient | null;
  me: RosterRow | null;
}) {
  const t = useStaffT();
  const settings = useSettings();
  const start = useVisitAction('start');
  const notHere = useVisitAction('not-here');
  const token = visitToken(visit);
  const busy = start.isPending || notHere.isPending;
  const fail = (err: unknown) =>
    toast({ title: t('doctor.called.failed'), description: errorMessage(err), tone: 'error' });

  return (
    <div className="flex flex-col gap-6 px-6 py-6" data-testid="called-panel">
      <div className="flex items-center gap-2">
        <StatusChip kind="visit" status="CALLED" />
        <LaneChip lane={visit.lane} />
        <BandChip band={visit.band} />
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-8 gap-y-4">
        <dt className="text-base text-muted-foreground">{t('staff.queues.col.token')}</dt>
        <dd className="font-mono text-xl leading-none font-semibold" data-testid="called-token">
          {token}
        </dd>
        <dt className="text-base text-muted-foreground">{t('staff.queues.col.name')}</dt>
        <dd className="text-title font-semibold break-words">
          {patient?.name ?? t('common.dash')}
        </dd>
        <dt className="text-base text-muted-foreground">{t('doctor.called.room')}</dt>
        <dd className="text-title font-semibold">
          {me?.roomName ?? visit.roomCode ?? t('common.dash')}
        </dd>
        <dt className="text-base text-muted-foreground">{t('doctor.called.sinceCall')}</dt>
        <dd className="flex items-baseline gap-2">
          {visit.calledAt ? (
            <>
              <ElapsedTimer
                since={visit.calledAt}
                label={t('doctor.called.sinceCall')}
                className="text-xl leading-none"
              />
              <span className="text-table text-muted-foreground">
                {formatClock(visit.calledAt)}
              </span>
            </>
          ) : (
            t('common.dash')
          )}
        </dd>
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={() => start.mutate(visit._id, { onError: fail })}
          disabled={busy}
          autoFocus
        >
          {start.isPending ? t('doctor.called.starting') : t('doctor.called.start')}
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            notHere.mutate(visit._id, {
              onSuccess: () => toast({ title: t('doctor.called.missed', { token }) }),
              onError: fail,
            })
          }
          disabled={busy}
        >
          {t('doctor.called.notHere')}
        </Button>
      </div>
      <p className="text-table text-muted-foreground">
        {t('doctor.called.notHereHelp', { minutes: settings.data?.missedRejoinMinutes ?? 30 })}
      </p>
    </div>
  );
}
