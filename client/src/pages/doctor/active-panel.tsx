import { useVisitDetail } from '@/api/queries';
import type { RosterRow } from '@/api/types';
import { EmptyState, ErrorState, LoadingLines } from '@/components/page-state';
import { useStaffT } from '@/i18n/use-staff-t';
import { activeMode } from '@/lib/doctor';
import { CalledPanel } from './called-panel';
import { ConsultPanel } from './consult-panel';
import { ReviewPanel } from './review-panel';

// §11.3 right panel: the doctor's active visit (roster `currentVisitId`, §17 addition) in
// its CALLED, consult (NEW) or review (REVIEW) screen; else the empty state.

export function ActivePanel({
  me,
  rosterPending,
  doctorName,
}: {
  me: RosterRow | null;
  rosterPending: boolean;
  doctorName: (id: string) => string | null;
}) {
  const t = useStaffT();
  const id = me?.currentVisitId ?? null;
  const q = useVisitDetail(id, { live: true });

  if (rosterPending) return <LoadingLines lines={6} className="p-6" />;
  if (!id) return <Empty />;
  if (q.isPending) return <LoadingLines lines={6} className="p-6" />;
  if (q.isError && !q.data) {
    return <ErrorState message={t('doctor.active.error')} onRetry={() => void q.refetch()} />;
  }
  const detail = q.data;
  const mode = activeMode(detail.visit);
  // Keyed by visit id so typed notes never carry over to the next patient.
  switch (mode) {
    case 'called':
      return <CalledPanel key={id} visit={detail.visit} patient={detail.patient} me={me} />;
    case 'consult':
      return <ConsultPanel key={id} detail={detail} doctorName={doctorName} />;
    case 'review':
      return <ReviewPanel key={id} detail={detail} doctorName={doctorName} />;
    default:
      return <Empty />;
  }
}

function Empty() {
  const t = useStaffT();
  return (
    <div
      className="flex h-full min-h-[320px] items-center justify-center"
      data-testid="active-empty"
    >
      <EmptyState title={t('doctor.active.empty')} />
    </div>
  );
}
