import * as React from 'react';
import { errorMessage } from '@/api/client';
import { useCatalogue, useCompleteVisit } from '@/api/queries';
import type { VisitDetail } from '@/api/types';
import { StatusChip } from '@/components/chips';
import { ResultFiles } from '@/components/result-files';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { visitToken } from '@/lib/doctor';
import { FusionViewer } from './fusion-viewer';
import { OrderTestsDialog, type OrderTarget } from './order-tests-dialog';
import { CaseHistoryCard } from './case-history-card';
import { useHistoryNav } from './history-nav';
import { PatientHistory } from './patient-history';
import { ReferDialog, type ReferTarget } from './refer-dialog';
import { ActionBar, Fact, Facts, PatientHeader, Region } from './visit-parts';

// §11.3 Review screen (REVIEW lane): the original consult notes, earlier reviews of this
// visit (read-only; a new review is appended under a dated heading by the server), the test
// list with result files (open/preview), the fusion viewer (§10.6), the case summary slot and
// patient History (§8A.2), review notes and advice;
// Complete · Order more tests (T15 → TESTS_PENDING again) · Refer.

export function ReviewPanel({
  detail,
  doctorName,
}: {
  detail: VisitDetail;
  doctorName: (id: string) => string | null;
}) {
  const t = useStaffT();
  const catalogue = useCatalogue();
  const { visit, patient, tests } = detail;
  const token = visitToken(visit);
  const [notes, setNotes] = React.useState('');
  const [advice, setAdvice] = React.useState('');
  const [orderTarget, setOrderTarget] = React.useState<OrderTarget | null>(null);
  const [referTarget, setReferTarget] = React.useState<ReferTarget | null>(null);
  const complete = useCompleteVisit();
  const historyNav = useHistoryNav();
  const first = visit.consult ?? {};
  const hasFirst = Boolean(first.chiefComplaint || first.notes || first.advice);
  const earlier = visit.review ?? {};
  const hasEarlier = Boolean(earlier.notes?.trim() || earlier.advice?.trim());
  const testName = (key: string) => catalogue.data?.find((c) => c.key === key)?.name ?? key;

  function onComplete() {
    complete.mutate(
      { id: visit._id, notes, advice },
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

  return (
    <div className="flex min-h-full flex-col" data-testid="review-panel">
      <PatientHeader visit={visit} patient={patient} />
      <div className="flex flex-1 flex-col gap-4 px-6 py-4">
        <Region title={t('doctor.review.firstConsult')} testId="first-consult">
          {hasFirst ? (
            <Facts>
              {first.chiefComplaint ? (
                <Fact label={t('doctor.consult.fields.chiefComplaint')} wide>
                  {first.chiefComplaint}
                </Fact>
              ) : null}
              {first.notes ? (
                <Fact label={t('doctor.consult.fields.notes')} wide>
                  {first.notes}
                </Fact>
              ) : null}
              {first.advice ? (
                <Fact label={t('doctor.consult.fields.advice')} wide>
                  {first.advice}
                </Fact>
              ) : null}
            </Facts>
          ) : (
            <p className="text-table text-muted-foreground">{t('doctor.review.noFirstNotes')}</p>
          )}
        </Region>

        {hasEarlier ? (
          <Region title={t('doctor.review.earlierReviews')} testId="earlier-reviews">
            <Facts>
              {earlier.notes?.trim() ? (
                <Fact label={t('doctor.review.fields.notes')} wide>
                  {earlier.notes}
                </Fact>
              ) : null}
              {earlier.advice?.trim() ? (
                <Fact label={t('doctor.review.fields.advice')} wide>
                  {earlier.advice}
                </Fact>
              ) : null}
            </Facts>
          </Region>
        ) : null}

        <Region
          title={t('doctor.review.tests')}
          meta={<span className="text-xs font-normal text-muted-foreground">{tests.length}</span>}
          testId="review-tests"
        >
          {tests.length === 0 ? (
            <p className="text-table text-muted-foreground">{t('doctor.review.noTests')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {tests.map((x) => (
                <li key={x._id} className="py-3 first:pt-0 last:pb-0" data-testid="review-test">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{testName(x.testKey)}</span>
                    <StatusChip kind="test" status={x.status} />
                    <span className="text-xs text-muted-foreground">{x.locationCode}</span>
                  </div>
                  {x.note ? (
                    <p className="mt-1 text-table text-muted-foreground">
                      {t('doctor.review.orderedNote', { note: x.note })}
                    </p>
                  ) : null}
                  {x.resultNote ? (
                    <p className="mt-1 text-table">
                      {t('doctor.review.resultNote', { note: x.resultNote })}
                    </p>
                  ) : null}
                  {x.status === 'CANCELLED' ? (
                    <p className="mt-1 text-table text-muted-foreground">
                      {t('doctor.review.cancelled', { reason: x.cancelReason ?? '' })}
                    </p>
                  ) : (
                    <ResultFiles
                      className="mt-2"
                      visitId={visit._id}
                      orderId={x._id}
                      files={x.files}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Region>

        {/* §10.6 / §11.3: only when the visit has an MRI + PET fusion (E22: none otherwise). */}
        <FusionViewer detail={detail} />
        <CaseHistoryCard visitId={visit._id} history={detail.history} nav={historyNav} />
        <PatientHistory
          history={detail.history}
          historyTests={detail.historyTests}
          doctorName={doctorName}
          nav={historyNav}
        />

        <div className="grid gap-4">
          <Field label={t('doctor.review.fields.notes')}>
            <Textarea value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <Field label={t('doctor.review.fields.advice')}>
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
          onClick={() =>
            setOrderTarget({ id: visit._id, token, notes, screen: { advice }, review: true })
          }
        >
          {t('doctor.review.orderMore')}
        </Button>
        <Button
          variant="outline"
          disabled={complete.isPending}
          onClick={() =>
            setReferTarget({
              id: visit._id,
              token,
              deptCode: visit.deptCode,
              band: visit.band,
              screen: { notes, advice },
            })
          }
        >
          {t('doctor.consult.actions.refer')}
        </Button>
      </ActionBar>
      <OrderTestsDialog target={orderTarget} onClose={() => setOrderTarget(null)} />
      <ReferDialog target={referTarget} onClose={() => setReferTarget(null)} />
    </div>
  );
}
