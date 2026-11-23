import * as React from 'react';
import { errorMessage } from '@/api/client';
import { useDemoAction, useDemoReset, useDemoStatus } from '@/api/queries';
import type { DemoConfig, DemoStatus } from '@/api/types';
import { StatusChip } from '@/components/chips';
import { ErrorState, LoadingLines, Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableEmptyRow,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import {
  activeSimulated,
  configErrors,
  hasErrors,
  mixTotal,
  sortDoctors,
  type ConfigErrors,
} from '@/lib/demo';
import { BANDS, DEPT_CODES, VISIT_STATUSES } from '@/lib/domain';
import { formatClock } from '@/lib/format';

// §11.2h / §19 Demo mode: Preload morning, Start / Stop / Reset, the §19.2 controls,
// and what the simulator is doing (who drives each doctor, simulated patients by
// status, recent problems). Status is polled every 2 s. The controls are locked while
// the demo runs (Stop to change them).

export default function DemoPage() {
  const t = useStaffT();
  const status = useDemoStatus();
  // Edits live here; until the first edit the form shows the server's config (the §19.2
  // defaults until a first Start).
  const [edited, setForm] = React.useState<DemoConfig | null>(null);
  const s = status.data;
  const form = edited ?? s?.config ?? null;

  if (status.isPending) {
    return (
      <div className="rounded-lg border border-border bg-surface" aria-busy="true">
        <LoadingLines lines={6} />
        <span className="sr-only">{t('staff.demo.loading')}</span>
      </div>
    );
  }
  if (!s || !form) {
    return (
      <div className="rounded-lg border border-border bg-surface">
        <ErrorState message={t('staff.demo.error')} onRetry={() => void status.refetch()} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {status.isError ? <Notice tone="warning">{t('staff.demo.error')}</Notice> : null}
      {s.afterClose ? (
        <Notice tone="warning" data-testid="demo-after-close">
          {t('staff.demo.afterClose', { time: s.opdCloseTime })}{' '}
          <code className="font-mono text-table">{t('staff.demo.afterCloseCommand')}</code>
        </Notice>
      ) : null}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[400px_minmax(0,1fr)]">
        <Controls status={s} form={form} setForm={setForm} />
        <StatusPanel status={s} />
      </div>
    </div>
  );
}

function Panel({
  title,
  children,
  end,
  testId,
  className,
}: {
  title: string;
  children: React.ReactNode;
  end?: React.ReactNode;
  testId?: string;
  className?: string;
}) {
  const id = React.useId();
  return (
    <section
      aria-labelledby={id}
      className={`min-w-0 rounded-lg border border-border bg-surface ${className ?? ''}`}
      data-testid={testId}
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        {end}
      </header>
      {children}
    </section>
  );
}

function PercentInput({
  id,
  label,
  value,
  disabled,
  invalid,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  disabled: boolean;
  invalid: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} className="text-table font-normal">
        {label}
      </Label>
      <div className="flex items-center gap-1">
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          className="w-16 text-right tabular-nums"
          value={Number.isFinite(value) ? value : ''}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))}
        />
        <span className="text-muted-foreground">%</span>
      </div>
    </div>
  );
}

function mixMessage(e: ConfigErrors['bandMix'], t: ReturnType<typeof useStaffT>) {
  if (e === 'sum') return t('staff.demo.mixSum');
  if (e === 'range') return t('staff.demo.mixRange');
  return null;
}

function Controls({
  status,
  form,
  setForm,
}: {
  status: DemoStatus;
  form: DemoConfig;
  setForm: (c: DemoConfig) => void;
}) {
  const t = useStaffT();
  const action = useDemoAction();
  const reset = useDemoReset();
  const [confirm, setConfirm] = React.useState(false);
  const errors = configErrors(form);
  const locked = status.running;
  const preloading = !!status.preload?.running;
  const busy = action.isPending || reset.isPending;

  const run = (a: 'start' | 'preload' | 'stop') =>
    action.mutate(a === 'stop' ? { action: 'stop' } : { action: a, config: form }, {
      onError: (err) =>
        toast({
          title: t('staff.demo.failed', { action: t(`staff.demo.${a}`).toLowerCase() }),
          description: errorMessage(err),
          tone: 'error',
        }),
    });

  const set = (patch: Partial<DemoConfig>) => setForm({ ...form, ...patch });
  const bandMsg = mixMessage(errors.bandMix, t);
  const deptMsg = mixMessage(errors.deptMix, t);

  return (
    <Panel title={t('staff.demo.controls')} testId="demo-controls" className="self-start">
      <form
        className="flex flex-col gap-4 px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!locked && !hasErrors(errors)) run('start');
        }}
      >
        <div className="flex flex-col gap-2 border-b border-border pb-3">
          <div className="flex flex-wrap gap-2">
            {locked ? (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => run('stop')}>
                {t('staff.demo.stop')}
              </Button>
            ) : (
              <Button type="submit" disabled={busy || hasErrors(errors)}>
                {t('staff.demo.start')}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={busy || preloading || hasErrors(errors)}
              onClick={() => run('preload')}
            >
              {t('staff.demo.preload')}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="ml-auto"
              disabled={busy}
              onClick={() => setConfirm(true)}
            >
              {t('staff.demo.reset')}
            </Button>
          </div>
          <p
            className="text-xs text-muted-foreground"
            data-testid="demo-preload-state"
            aria-live="polite"
          >
            {status.preload?.running
              ? t('staff.demo.preloading', status.preload)
              : status.preload
                ? t('staff.demo.preloaded', status.preload)
                : t('staff.demo.preloadHelp', { count: status.preloadCount })}
          </p>
        </div>
        <p className="text-table text-muted-foreground">
          {locked ? t('staff.demo.lockedWhileRunning') : t('staff.demo.offByDefault')}
        </p>

        <div className="flex flex-col gap-1">
          <Label htmlFor="demo-interval">{t('staff.demo.arrival')}</Label>
          <div className="flex items-center gap-2">
            <Input
              id="demo-interval"
              type="number"
              min={5}
              max={600}
              className="w-20 text-right tabular-nums"
              value={Number.isFinite(form.arrivalIntervalSec) ? form.arrivalIntervalSec : ''}
              disabled={locked}
              aria-invalid={errors.arrivalIntervalSec ? true : undefined}
              aria-describedby="demo-interval-help"
              onChange={(e) =>
                set({ arrivalIntervalSec: e.target.value === '' ? NaN : Number(e.target.value) })
              }
            />
            <span className="text-muted-foreground">{t('staff.demo.seconds')}</span>
          </div>
          <p
            id="demo-interval-help"
            className={
              errors.arrivalIntervalSec
                ? 'text-xs text-error-text'
                : 'text-xs text-muted-foreground'
            }
          >
            {errors.arrivalIntervalSec ? t('staff.demo.rangeError') : t('staff.demo.arrivalHelp')}
          </p>
        </div>

        <fieldset className="flex flex-col gap-2" aria-describedby="demo-band-total">
          <legend className="mb-1 text-base font-semibold">{t('staff.demo.bandMix')}</legend>
          <div className="flex flex-wrap gap-3">
            {BANDS.map((b) => (
              <PercentInput
                key={b}
                id={`demo-band-${b}`}
                label={t(`domain.band.${b}`)}
                value={form.bandMix[b]}
                disabled={locked}
                invalid={!!errors.bandMix}
                onChange={(v) => set({ bandMix: { ...form.bandMix, [b]: v } })}
              />
            ))}
            <PercentInput
              id="demo-redflag"
              label={t('staff.demo.redFlag')}
              value={form.redFlagPct}
              disabled={locked}
              invalid={!!errors.redFlagPct}
              onChange={(v) => set({ redFlagPct: v })}
            />
          </div>
          <p
            id="demo-band-total"
            className={bandMsg ? 'text-xs text-error-text' : 'text-xs text-muted-foreground'}
          >
            {t('staff.demo.total', { total: mixTotal(form.bandMix) })}
            {bandMsg ? ` · ${bandMsg}` : ` · ${t('staff.demo.redFlagHelp')}`}
          </p>
        </fieldset>

        <fieldset className="flex flex-col gap-2" aria-describedby="demo-dept-total demo-dept-hint">
          <legend className="mb-1 text-base font-semibold">{t('staff.demo.deptMix')}</legend>
          <div className="flex flex-wrap gap-3">
            {DEPT_CODES.map((d) => (
              <PercentInput
                key={d}
                id={`demo-dept-${d}`}
                label={t(`domain.dept.${d}`)}
                value={form.deptMix[d]}
                disabled={locked}
                invalid={!!errors.deptMix}
                onChange={(v) => set({ deptMix: { ...form.deptMix, [d]: v } })}
              />
            ))}
          </div>
          <p
            id="demo-dept-total"
            className={deptMsg ? 'text-xs text-error-text' : 'text-xs text-muted-foreground'}
          >
            {t('staff.demo.total', { total: mixTotal(form.deptMix) })}
            {deptMsg ? ` · ${deptMsg}` : null}
          </p>
          <p
            id="demo-dept-hint"
            className="text-xs text-muted-foreground"
            data-testid="demo-dept-hint"
          >
            {t('staff.demo.deptHint')}
          </p>
        </fieldset>

        <div className="flex flex-col gap-2">
          {(['realTriage', 'autoDoctors', 'autoTechnician', 'autoCheckIn'] as const).map((k) => (
            <div key={k} className="flex items-start gap-2">
              <Checkbox
                id={`demo-${k}`}
                className="mt-0.5"
                checked={form[k]}
                disabled={locked}
                onCheckedChange={(v) => set({ [k]: v === true })}
              />
              <Label htmlFor={`demo-${k}`} className="font-normal leading-5">
                {t(`staff.demo.${k}`)}
              </Label>
            </div>
          ))}
        </div>
      </form>

      <Dialog open={confirm} onOpenChange={(o) => !reset.isPending && setConfirm(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('staff.demo.resetTitle')}</DialogTitle>
            <DialogDescription>
              {t('staff.demo.resetBody', {
                visits: status.simulated.visits,
                patients: status.simulated.patients,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={reset.isPending} onClick={() => setConfirm(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={reset.isPending}
              onClick={() =>
                reset.mutate(undefined, {
                  onSuccess: (r) => {
                    setConfirm(false);
                    toast({
                      title: t('staff.demo.resetDone', r.deleted),
                      tone: 'success',
                    });
                  },
                  onError: (err) =>
                    toast({
                      title: t('staff.demo.failed', {
                        action: t('staff.demo.reset').toLowerCase(),
                      }),
                      description: errorMessage(err),
                      tone: 'error',
                    }),
                })
              }
            >
              {t('staff.demo.resetConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function StatusPanel({ status }: { status: DemoStatus }) {
  const t = useStaffT();
  const doctors = sortDoctors(status.doctors);
  const byStatus = VISIT_STATUSES.filter((k) => (status.simulated.byStatus[k] ?? 0) > 0);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Panel
        title={t('staff.demo.status')}
        testId="demo-status"
        end={
          <span className="text-table tabular-nums" data-testid="demo-running">
            {status.running && status.startedAt
              ? t('staff.demo.running', { time: formatClock(status.startedAt) })
              : t('staff.demo.stopped')}
          </span>
        }
      >
        <div className="flex flex-col gap-3 px-4 py-3">
          <dl className="flex flex-wrap gap-x-8 gap-y-2">
            <div>
              <dt className="text-table text-muted-foreground">{t('staff.demo.simulated')}</dt>
              <dd className="text-title font-semibold tabular-nums" data-testid="demo-sim-patients">
                {status.simulated.patients}
              </dd>
            </div>
            <div>
              <dt className="text-table text-muted-foreground">{t('staff.demo.inOpd')}</dt>
              <dd className="text-title font-semibold tabular-nums" data-testid="demo-sim-active">
                {activeSimulated(status)}
              </dd>
            </div>
          </dl>
          {byStatus.length ? (
            <div>
              <p className="mb-1 text-table text-muted-foreground">{t('staff.demo.byStatus')}</p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
                {byStatus.map((k) => (
                  <li key={k} className="flex items-center gap-1.5">
                    <StatusChip kind="visit" status={k} />
                    <span className="tabular-nums">{status.simulated.byStatus[k]}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {status.running ? (
            <div>
              <p className="mb-1 text-table text-muted-foreground">{t('staff.demo.activity')}</p>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-0.5 text-table sm:grid-cols-3">
                {(Object.keys(status.activity) as (keyof DemoStatus['activity'])[]).map((k) => (
                  <div key={k} className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">{t(`staff.demo.act.${k}`)}</dt>
                    <dd className="font-semibold tabular-nums">{status.activity[k]}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {status.datasetPairs > 0
              ? t('staff.demo.dataset', { count: status.datasetPairs })
              : t('staff.demo.noDataset')}
          </p>
        </div>
      </Panel>

      <Panel title={t('staff.demo.doctors')} testId="demo-doctors">
        <Table aria-label={t('staff.demo.doctors')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('staff.demo.col.doctor')}</TableHead>
              <TableHead className="w-12">{t('staff.demo.col.dept')}</TableHead>
              <TableHead className="w-14">{t('staff.demo.col.room')}</TableHead>
              <TableHead className="w-28">{t('staff.demo.col.status')}</TableHead>
              <TableHead className="w-52">{t('staff.demo.col.driver')}</TableHead>
              <TableHead className="w-24">{t('staff.demo.col.patient')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {doctors.length === 0 ? (
              <TableEmptyRow columns={6} title={t('staff.demo.noDoctors')} />
            ) : (
              doctors.map((d) => (
                <TableRow key={d.doctorId} data-testid="demo-doctor" data-driver={d.driver}>
                  <TableCell className="font-semibold">{d.name}</TableCell>
                  <TableCell>{d.dept}</TableCell>
                  <TableCell className="tabular-nums">{d.roomCode}</TableCell>
                  <TableCell>
                    <StatusChip kind="doctor" status={d.status} />
                  </TableCell>
                  <TableCell className={d.driver === 'HUMAN' ? 'font-semibold' : undefined}>
                    {t(`staff.demo.driver.${d.driver}`)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {d.token ?? t('common.dash')}
                    {d.token && d.patientSimulated === false ? (
                      <span className="ml-1 text-xs text-muted-foreground">
                        {t('staff.demo.realPatient')}
                      </span>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Panel>

      <Panel title={t('staff.demo.errors')} testId="demo-errors">
        {status.errors.length === 0 ? (
          <p className="px-4 py-3 text-table text-muted-foreground">{t('staff.demo.noErrors')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {status.errors.map((e, i) => (
              <li key={`${e.at}-${i}`} className="px-4 py-2 text-table">
                <span className="tabular-nums text-muted-foreground">{formatClock(e.at)}</span>{' '}
                <span className="font-semibold">{e.action}</span> · {e.message}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
