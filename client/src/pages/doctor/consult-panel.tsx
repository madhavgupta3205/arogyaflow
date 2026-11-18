import * as React from 'react';
import { errorMessage } from '@/api/client';
import { useCompleteVisit } from '@/api/queries';
import type { VisitDetail } from '@/api/types';
import { ChangeBandDialog } from '@/components/change-band-dialog';
import { ReservedSlot } from '@/components/reserved-slot';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { chiefComplaintPrefill, visitToken } from '@/lib/doctor';
import type { Band } from '@/lib/domain';
import { OrderTestsDialog, type OrderTarget } from './order-tests-dialog';
import { PatientHistory } from './patient-history';
import { ReferDialog, type ReferTarget } from './refer-dialog';
import { ActionBar, PatientHeader, TriageCard } from './visit-parts';

// §11.3 Consult screen (NEW lane): patient header, triage card, history, chief complaint
// (prefilled), clinical notes, advice; Complete · Order tests · Refer · Change band.

export function ConsultPanel({
  detail,
  doctorName,
}: {
  detail: VisitDetail;
  doctorName: (id: string) => string | null;
}) {
  const t = useStaffT();
  const { visit, patient } = detail;
  const token = visitToken(visit);
  const [chief, setChief] = React.useState(() => chiefComplaintPrefill(visit.triage));
  const [notes, setNotes] = React.useState('');
  const [advice, setAdvice] = React.useState('');
  const [orderTarget, setOrderTarget] = React.useState<OrderTarget | null>(null);
  const [referTarget, setReferTarget] = React.useState<ReferTarget | null>(null);
  const [bandTarget, setBandTarget] = React.useState<{
    id: string;
    token: string;
    band: Band;
  } | null>(null);
  const complete = useCompleteVisit();

  function onComplete() {
    complete.mutate(
      { id: visit._id, chiefComplaint: chief, notes, advice },
      {
        onSuccess: () =>
          toast({ title: t('doctor.consult.completed', { token }), tone: 'success' }),
        onError: (err) =>
          toast({
            title: t('doctor.consult.failed'),
            description: errorMessage(err),
            tone: 'error',
          }),
      },
    );
  }

  // §17.5 order-tests takes `notes` only: the dialog starts from what is on screen
  // (chief complaint + clinical notes) so nothing typed is lost silently.
  const orderNotesPrefill = [
    chief.trim() ? `${t('doctor.consult.fields.chiefComplaint')}: ${chief.trim()}` : '',
    notes.trim(),
  ]
    .filter(Boolean)
    .join('\n\n');

  return (
    <div className="flex min-h-full flex-col" data-testid="consult-panel">
      <PatientHeader visit={visit} patient={patient} />
      <div className="flex flex-1 flex-col gap-4 px-6 py-4">
        <TriageCard visit={visit} />
        <ReservedSlot
          testId="slot-summary"
          title={t('doctor.slots.summary.title')}
          detail={t('doctor.slots.summary.detail')}
        />
        <PatientHistory
          history={detail.history}
          historyTests={detail.historyTests}
          doctorName={doctorName}
        />
        <div className="grid gap-4">
          <Field
            label={t('doctor.consult.fields.chiefComplaint')}
            helper={t('doctor.consult.fields.chiefHelper')}
          >
            <Textarea
              value={chief}
              maxLength={2000}
              onChange={(e) => setChief(e.target.value)}
              className="min-h-16"
            />
          </Field>
          <Field label={t('doctor.consult.fields.notes')}>
            <Textarea value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <Field label={t('doctor.consult.fields.advice')}>
            <Textarea value={advice} maxLength={2000} onChange={(e) => setAdvice(e.target.value)} />
          </Field>
        </div>
      </div>
      <ActionBar>
        <Button onClick={onComplete} disabled={complete.isPending}>
          {complete.isPending
            ? t('doctor.consult.actions.completing')
            : t('doctor.consult.actions.complete')}
        </Button>
        <Button
          variant="outline"
          disabled={complete.isPending}
          onClick={() => setOrderTarget({ id: visit._id, token, notes: orderNotesPrefill })}
        >
          {t('doctor.consult.actions.orderTests')}
        </Button>
        <Button
          variant="outline"
          disabled={complete.isPending}
          onClick={() =>
            setReferTarget({ id: visit._id, token, deptCode: visit.deptCode, band: visit.band })
          }
        >
          {t('doctor.consult.actions.refer')}
        </Button>
        <Button
          variant="ghost"
          disabled={complete.isPending}
          onClick={() => setBandTarget({ id: visit._id, token, band: visit.band })}
        >
          {t('doctor.consult.actions.changeBand')}
        </Button>
      </ActionBar>
      <OrderTestsDialog target={orderTarget} onClose={() => setOrderTarget(null)} />
      <ReferDialog target={referTarget} onClose={() => setReferTarget(null)} />
      <ChangeBandDialog target={bandTarget} onClose={() => setBandTarget(null)} />
    </div>
  );
}
