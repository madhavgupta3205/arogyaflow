import * as React from 'react';
import { errorMessage } from '@/api/client';
import { useCatalogue, useVisitDetail } from '@/api/queries';
import { BandChip, ConfidenceBadge, LaneChip, StatusChip, TagChip } from '@/components/chips';
import { ErrorState, LoadingLines } from '@/components/page-state';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useStaffT } from '@/i18n/use-staff-t';
import { formatClock } from '@/lib/format';
import { visitToken } from '@/lib/registration';

// §11.2b View details: staff view of GET /visits/:id (no patient history, §4.2).

export function VisitDetailsDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useStaffT();
  // Keep the last id while the dialog fades out, so it doesn't flash a loading state.
  const [shownId, setShownId] = React.useState(id);
  if (id && id !== shownId) setShownId(id);
  const q = useVisitDetail(id ?? shownId);
  const catalogue = useCatalogue();
  const d = q.data;
  const v = d?.visit;
  const testName = (k: string) => catalogue.data?.find((c) => c.key === k)?.name ?? k;

  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>
            {v
              ? t('staff.queues.details.title', { token: visitToken(v) })
              : t('staff.queues.details.loading')}
          </DialogTitle>
          <DialogDescription className="sr-only">{t('staff.queues.viewDetails')}</DialogDescription>
        </DialogHeader>
        {q.isPending ? (
          <LoadingLines lines={6} className="px-0" />
        ) : q.isError || !v ? (
          <ErrorState
            message={`${t('staff.queues.details.error')} ${errorMessage(q.error)}`}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <dl className="grid max-h-[60vh] grid-cols-[150px_minmax(0,1fr)] gap-x-4 gap-y-2 overflow-y-auto text-base">
            <Row label={t('staff.queues.details.patient')}>
              <span className="break-words">
                {d.patient
                  ? `${d.patient.name} · ${d.patient.age} · ${t(`domain.genderShort.${d.patient.gender}`)}`
                  : t('common.dash')}
              </span>
            </Row>
            <Row label={t('staff.queues.details.phone')}>
              <span className="font-mono">{d.patient?.phone ?? t('common.dash')}</span>
            </Row>
            <Row label={t('staff.queues.details.dept')}>{t(`domain.dept.${v.deptCode}`)}</Row>
            <Row label={t('staff.queues.details.lane')}>
              <LaneChip lane={v.lane} />
            </Row>
            <Row label={t('staff.queues.details.status')}>
              <span className="flex flex-wrap items-center gap-2">
                <StatusChip kind="visit" status={v.status} />
                {v.tags.map((tag) => (
                  <TagChip key={tag} tag={tag} />
                ))}
              </span>
            </Row>
            <Row label={t('staff.queues.details.band')}>
              <BandChip band={v.band} />
            </Row>
            <Row label={t('staff.queues.details.suggested')}>
              <span className="flex flex-wrap items-center gap-2">
                <BandChip band={v.triage.suggestedBand} />
                <ConfidenceBadge confidence={v.triage.confidence} />
              </span>
            </Row>
            {v.triage.changeReason ? (
              <Row label={t('staff.queues.details.changedReason')}>
                <span className="break-words">{v.triage.changeReason}</span>
              </Row>
            ) : null}
            <Row label={t('staff.queues.details.reasons')}>
              {v.triage.reasons.length ? (
                <ul className="list-disc pl-5">
                  {v.triage.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              ) : (
                t('staff.queues.details.none')
              )}
            </Row>
            <Row label={t('staff.queues.details.redFlags')}>
              {v.triage.redFlags.length
                ? v.triage.redFlags.map((f) => t(`redFlag.keys.${f}`)).join(', ')
                : t('staff.queues.details.none')}
            </Row>
            <Row label={t('staff.queues.details.symptoms')}>
              <span className="break-words">
                {[
                  ...v.triage.chips.map((c) => t(`chips.${c}`)),
                  ...(v.triage.freeText ? [`“${v.triage.freeText}”`] : []),
                ].join(', ') || t('staff.queues.details.none')}
              </span>
            </Row>
            <Row label={t('staff.queues.details.duration')}>
              {t(`domain.duration.${v.triage.duration}`)} ·{' '}
              {t(`domain.severity.${v.triage.severity}`)}
            </Row>
            <Row label={t('staff.queues.details.arrived')}>
              <span className="tabular-nums">{formatClock(v.arrivalAt)}</span>
            </Row>
            {v.calledAt ? (
              <Row label={t('staff.queues.details.called')}>
                <span className="tabular-nums">
                  {formatClock(v.calledAt)}
                  {v.roomCode ? ` · ${t('staff.queues.details.room')} ${v.roomCode}` : ''}
                </span>
              </Row>
            ) : null}
            {d.tests.length ? (
              <Row label={t('staff.queues.details.tests')}>
                <ul className="flex flex-col gap-1">
                  {d.tests.map((x) => (
                    <li key={x._id} className="flex flex-wrap items-center gap-2">
                      {testName(x.testKey)} <StatusChip kind="test" status={x.status} />
                    </li>
                  ))}
                </ul>
              </Row>
            ) : null}
          </dl>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-table text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}
