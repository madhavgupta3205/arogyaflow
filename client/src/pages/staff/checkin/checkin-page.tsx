import * as React from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '@/api/client';
import { useCatalogue, useCheckIn, useVisitSearch } from '@/api/queries';
import type { SearchResult, Slip as SlipData } from '@/api/types';
import { StatusChip } from '@/components/chips';
import { Notice } from '@/components/page-state';
import { Slip } from '@/components/slip';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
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
import { useStaffT } from '@/i18n/use-staff-t';
import { formatClock, formatDate } from '@/lib/format';
import { isSearchQuery, visitToken } from '@/lib/registration';
import { publicBaseUrl } from '@/lib/public-url';

// §11.2c Check-in: search by phone or token → REPORTS_READY visits can be checked in
// (review token, slip, preferred doctor + reservation); TESTS_PENDING list the pending
// tests with check-in disabled; expired reviews point to a follow-up registration.

const COLS = 6;

export default function CheckinPage() {
  const t = useStaffT();
  const [input, setInput] = React.useState('');
  const [q, setQ] = React.useState<string | null>(null);
  const [invalid, setInvalid] = React.useState(false);
  const [done, setDone] = React.useState<SlipData | null>(null);
  const search = useVisitSearch(q);
  const checkIn = useCheckIn();
  const catalogue = useCatalogue();
  const printRef = React.useRef<HTMLButtonElement>(null);
  const testName = (k: string) => catalogue.data?.find((c) => c.key === k)?.name ?? k;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!isSearchQuery(input)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDone(null);
    setQ(input.trim());
  }

  function doCheckIn(r: SearchResult) {
    checkIn.mutate(r.visit._id, {
      onSuccess: (res) => {
        setDone(res.slip);
        toast({ title: t('staff.checkin.done', { token: res.slip.token }), tone: 'success' });
        window.requestAnimationFrame(() => printRef.current?.focus());
      },
      onError: (err) =>
        toast({ title: t('staff.checkin.failed'), description: errorMessage(err), tone: 'error' }),
    });
  }

  const results = search.data ?? [];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <form onSubmit={submit} className="flex items-start gap-2" noValidate>
          <Field
            label={t('staff.checkin.search')}
            helper={t('staff.checkin.searchHelper')}
            error={invalid ? t('staff.checkin.searchInvalid') : undefined}
            className="w-[320px]"
          >
            <Input
              name="q"
              autoFocus
              autoComplete="off"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="font-mono"
            />
          </Field>
          <Button type="submit" className="mt-[26px]">
            {t('staff.checkin.searchButton')}
          </Button>
        </form>

        {q === null ? (
          <p className="text-base text-muted-foreground">{t('staff.checkin.prompt')}</p>
        ) : (
          <div className="rounded-lg border border-border bg-surface">
            <Table aria-label={t('staff.titles.checkin')}>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20">{t('staff.checkin.col.token')}</TableHead>
                  <TableHead className="w-[28%]">{t('staff.checkin.col.name')}</TableHead>
                  <TableHead className="w-14">{t('staff.checkin.col.dept')}</TableHead>
                  <TableHead>{t('staff.checkin.col.status')}</TableHead>
                  <TableHead className="min-w-[120px]">{t('staff.checkin.col.tests')}</TableHead>
                  <TableHead>{t('staff.checkin.col.action')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {search.isPending ? (
                  <TableSkeletonRows rows={2} columns={COLS} />
                ) : search.isError ? (
                  <TableErrorRow
                    columns={COLS}
                    message={t('staff.checkin.error')}
                    onRetry={() => void search.refetch()}
                  />
                ) : results.length === 0 ? (
                  <TableEmptyRow columns={COLS} title={t('staff.checkin.empty', { q })} />
                ) : (
                  results.map((r) => (
                    <ResultRow
                      key={r.visit._id}
                      r={r}
                      testName={testName}
                      onCheckIn={() => doCheckIn(r)}
                      busy={checkIn.isPending}
                    />
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <div className="min-w-0">
        {done ? (
          <section aria-labelledby="ci-slip-h" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="ci-slip-h" className="text-title font-semibold">
                {t('staff.register.slipHeading', { token: done.token })}
              </h2>
              <Button ref={printRef} className="ml-auto" onClick={() => window.print()}>
                {t('staff.register.print')}
              </Button>
            </div>
            <Notice tone="info">
              <p>
                {done.preferredDoctorName
                  ? t('staff.checkin.preferredDoctor', { name: done.preferredDoctorName })
                  : t('staff.checkin.noPreferred')}
              </p>
              {done.preferredDoctorName ? (
                <p>
                  {done.reviewReservedUntil
                    ? t('staff.checkin.reservedUntil', {
                        time: formatClock(done.reviewReservedUntil),
                      })
                    : t('staff.checkin.notReserved')}
                </p>
              ) : null}
            </Notice>
            <div className="self-start rounded-lg border border-border">
              <Slip slip={done} band={null} origin={publicBaseUrl()} />
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function ResultRow({
  r,
  testName,
  onCheckIn,
  busy,
}: {
  r: SearchResult;
  testName: (k: string) => string;
  onCheckIn: () => void;
  busy: boolean;
}) {
  const t = useStaffT();
  const v = r.visit;
  const pending = r.tests.filter((x) => x.status === 'ORDERED');
  let action: React.ReactNode;
  if (v.status === 'REPORTS_READY') {
    action = (
      <Button size="sm" onClick={onCheckIn} disabled={busy}>
        {busy ? t('staff.checkin.checkingIn') : t('staff.checkin.checkIn')}
      </Button>
    );
  } else if (v.status === 'TESTS_PENDING') {
    action = (
      <Button size="sm" variant="outline" disabled>
        {t('staff.checkin.checkIn')}
      </Button>
    );
  } else if (v.status === 'COMPLETED' && v.outcome === 'EXPIRED') {
    action = (
      <span className="flex flex-col items-start gap-1">
        <span className="text-table text-error-text">
          {t('staff.checkin.expired', { date: formatDate(v.reviewValidUntil) })}
        </span>
        <Link
          to={`/staff/register?phone=${r.patient?.phone ?? ''}&followUp=1`}
          className="text-table font-semibold text-primary underline-offset-2 hover:underline"
        >
          {t('staff.checkin.registerFollowUp')}
        </Link>
      </span>
    );
  } else if (
    v.lane === 'REVIEW' &&
    ['WAITING', 'CALLED', 'IN_CONSULT', 'MISSED'].includes(v.status)
  ) {
    action = (
      <span className="text-table text-muted-foreground">{t('staff.checkin.checkedIn')}</span>
    );
  } else {
    action = (
      <span className="text-table text-muted-foreground">{t('staff.checkin.otherStatus')}</span>
    );
  }
  return (
    <TableRow data-testid="checkin-row">
      <TableCell className="font-mono font-semibold whitespace-nowrap">{visitToken(v)}</TableCell>
      <TableCell className="max-w-0">
        <span className="block truncate" title={r.patient?.name}>
          {r.patient?.name ?? t('common.dash')}
        </span>
      </TableCell>
      <TableCell>{v.deptCode}</TableCell>
      <TableCell>
        <StatusChip kind="visit" status={v.status} />
      </TableCell>
      <TableCell className="text-table">
        {v.status === 'TESTS_PENDING' && pending.length ? (
          <span className="text-warning-fg">
            {t('staff.checkin.pendingTests', {
              tests: pending.map((x) => testName(x.testKey)).join(', '),
            })}
          </span>
        ) : r.tests.length ? (
          r.tests.map((x) => testName(x.testKey)).join(', ')
        ) : (
          t('common.dash')
        )}
      </TableCell>
      <TableCell>{action}</TableCell>
    </TableRow>
  );
}
