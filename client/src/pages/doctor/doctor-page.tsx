import * as React from 'react';
import { LogOutIcon, StethoscopeIcon } from 'lucide-react';
import { useDepartments, useDoctors, useQueue, useRoster } from '@/api/queries';
import type { QueueRow } from '@/api/types';
import { useAuth } from '@/auth/auth-context';
import { AppNavItem, AppShell, SplitPane } from '@/components/layout/app-shell';
import { ErrorState, Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/toast';
import { useLiveUpdates } from '@/hooks/use-socket';
import { useStaffT } from '@/i18n/use-staff-t';
import { doctorCounters } from '@/lib/doctor';
import { doctorRooms } from '@/lib/socket-invalidation';
import { ActivePanel } from './active-panel';
import { CallSpecificDialog } from './call-specific-dialog';
import { QueuePanel } from './queue-panel';
import { CounterStrip, DoctorTitle, StatusToggle } from './top-bar';

// §11.3 Doctor View (/doctor, role DOCTOR): top bar, live queue (left), active patient
// (right). Joins the §15 rooms dept:{own dept} and doctor:{own id}.

export default function DoctorPage() {
  const t = useStaffT();
  const { user, signOut } = useAuth();
  const doctorId = user?.doctorId ?? null;
  const roster = useRoster();
  const departments = useDepartments();
  const doctors = useDoctors();
  const me = roster.data?.find((r) => r.doctorId === doctorId) ?? null;
  const dept = me?.deptCode ?? null;
  const live = useLiveUpdates(doctorRooms(dept, doctorId));
  const queue = useQueue(dept ?? 'M', dept !== null);
  const [callTarget, setCallTarget] = React.useState<QueueRow | null>(null);

  const deptName = dept
    ? (departments.data?.find((d) => d.code === dept)?.name ?? t(`domain.dept.${dept}`))
    : null;
  const doctorName = React.useCallback(
    (id: string) => doctors.data?.find((d) => d._id === id)?.name ?? null,
    [doctors.data],
  );

  React.useEffect(() => {
    document.title = `${t('doctor.title')} · ${t('common.appName')}`;
  }, [t]);

  return (
    <AppShell
      flush
      title={<DoctorTitle me={me} name={user?.name ?? ''} deptName={deptName} />}
      nav={<AppNavItem icon={StethoscopeIcon} label={t('doctor.nav.consult')} to="/doctor" />}
      topBarEnd={
        <>
          <CounterStrip counters={doctorCounters(queue.data, me)} />
          <StatusToggle me={me} />
          <Button variant="ghost" size="sm" onClick={signOut}>
            <LogOutIcon strokeWidth={1.75} />
            {t('common.signOut')}
          </Button>
        </>
      }
    >
      {!live ? (
        <Notice tone="warning" className="m-4 mb-0">
          {t('staff.live.offline')}
        </Notice>
      ) : null}
      {roster.isError && !roster.data ? (
        <ErrorState message={t('doctor.top.rosterError')} onRetry={() => void roster.refetch()} />
      ) : roster.data && !me ? (
        <Notice tone="warning" className="m-6">
          {t('doctor.top.notRostered')}
        </Notice>
      ) : (
        <SplitPane
          leftLabel={t('doctor.queue.label')}
          rightLabel={t('doctor.active.label')}
          left={
            <QueuePanel
              me={me}
              roster={roster.data}
              queue={queue}
              deptName={deptName ?? ''}
              doctorName={doctorName}
              onCallSpecific={setCallTarget}
            />
          }
          right={<ActivePanel me={me} rosterPending={roster.isPending} doctorName={doctorName} />}
        />
      )}
      <CallSpecificDialog target={callTarget} onClose={() => setCallTarget(null)} />
      <Toaster />
    </AppShell>
  );
}
