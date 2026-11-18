import { errorMessage } from '@/api/client';
import { useRosterPatch } from '@/api/queries';
import type { RosterRow } from '@/api/types';
import { StatusChip } from '@/components/chips';
import { ChoiceGroup } from '@/components/choice-group';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import type { DoctorCounters } from '@/lib/doctor';

// §11.3 top bar: doctor name, dept, room, own status toggle, counters.

type ManualStatus = 'AVAILABLE' | 'BREAK' | 'OFF_DUTY';
const MANUAL: readonly ManualStatus[] = ['AVAILABLE', 'BREAK', 'OFF_DUTY'];

export function DoctorTitle({
  me,
  name,
  deptName,
}: {
  me: RosterRow | null;
  name: string;
  deptName: string | null;
}) {
  return (
    <span className="flex min-w-0 flex-col leading-tight">
      <span className="truncate text-base font-semibold" data-testid="doctor-name">
        {me?.doctorName || name}
      </span>
      {me ? (
        <span
          className="truncate text-xs font-normal text-muted-foreground"
          data-testid="doctor-place"
        >
          {[deptName, me.roomName].filter(Boolean).join(' · ')}
        </span>
      ) : null}
    </span>
  );
}

export function CounterStrip({ counters }: { counters: DoctorCounters }) {
  const t = useStaffT();
  return (
    <dl className="flex items-center gap-4" data-testid="doctor-counters">
      {(['newWaiting', 'urgentWaiting', 'reviewWaiting', 'seenToday'] as const).map((k) => (
        <div key={k} className="flex flex-col items-end leading-tight" data-counter={k}>
          <dt className="order-last text-xs whitespace-nowrap text-muted-foreground">
            {t(`doctor.top.counters.${k}`)}
          </dt>
          <dd className="text-base font-semibold tabular-nums">
            {counters[k] ?? t('common.dash')}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function StatusToggle({ me }: { me: RosterRow | null }) {
  const t = useStaffT();
  const patch = useRosterPatch();
  if (!me) return null;
  const busy = me.status === 'BUSY' || me.currentVisitId !== null;
  return (
    <div className="flex items-center gap-2">
      <span id="doctor-status-label" className="sr-only">
        {t('doctor.top.statusLabel')}
      </span>
      {busy ? (
        <span title={t('doctor.top.busyHint')}>
          <StatusChip kind="doctor" status="BUSY" />
        </span>
      ) : null}
      <ChoiceGroup<ManualStatus>
        labelledBy="doctor-status-label"
        name="doctor-status"
        className="flex-nowrap"
        options={MANUAL.map((s) => ({ value: s, label: t(`domain.doctorStatus.${s}`) }))}
        value={me.status === 'BUSY' ? '' : (me.status as ManualStatus)}
        disabled={busy || patch.isPending}
        onChange={(status) => {
          if (status === me.status) return;
          patch.mutate(
            { id: me.id, status },
            {
              onError: (err) =>
                toast({
                  title: t('doctor.top.statusFailed'),
                  description: errorMessage(err),
                  tone: 'error',
                }),
            },
          );
        }}
      />
    </div>
  );
}
