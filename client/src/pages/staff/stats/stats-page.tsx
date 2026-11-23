import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDepartments, useTodayStats } from '@/api/queries';
import type { StatsBlock, TodayStats, WaitGroup } from '@/api/types';
import { BandChip, LaneChip } from '@/components/chips';
import { EmptyState, ErrorState } from '@/components/page-state';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useStaffT } from '@/i18n/use-staff-t';
import { formatClock, formatDate } from '@/lib/format';
import { DEPT_CODES, type DeptCode } from '@/lib/domain';
import { formatPct, formatWait, isEmptyDay, waitChartRows, WAIT_GROUPS } from '@/lib/stats';
import { WaitChart } from './wait-chart';

// §11.2f / §20.2 fairness statistics for today, overall and per department. Plain
// labelled numbers and tables (no KPI tiles, no trend arrows: arogya-ui §1), one bar
// chart. Live: refetched on §15 queue/visit events and every 60 s.

const ALL = 'all';

function isDept(v: string | null): v is DeptCode {
  return v !== null && (DEPT_CODES as readonly string[]).includes(v);
}

export default function StatsPage() {
  const t = useStaffT();
  const [params, setParams] = useSearchParams();
  const departments = useDepartments();
  const raw = params.get('dept');
  const dept: DeptCode | null = isDept(raw) ? raw : null;
  const q = useTodayStats(dept);
  const deptName = (d: DeptCode) =>
    departments.data?.find((x) => x.code === d)?.name ?? t(`domain.dept.${d}`);

  const setDept = (v: string) => {
    const next = new URLSearchParams(params);
    if (v === ALL) next.delete('dept');
    else next.set('dept', v);
    setParams(next, { replace: true });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={dept ?? ALL} onValueChange={setDept}>
          <TabsList aria-label={t('staff.stats.deptTabs')}>
            <TabsTrigger value={ALL}>{t('staff.stats.all')}</TabsTrigger>
            {DEPT_CODES.map((d) => (
              <TabsTrigger key={d} value={d}>
                {deptName(d)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {q.data ? (
          <p className="text-table text-muted-foreground tabular-nums" data-testid="stats-asof">
            {t('staff.stats.asOf', {
              date: formatDate(q.data.generatedAt),
              time: formatClock(q.data.generatedAt),
            })}
          </p>
        ) : null}
      </div>

      {q.isPending ? (
        <StatsSkeleton />
      ) : q.isError && !q.data ? (
        <div className="rounded-lg border border-border bg-surface">
          <ErrorState message={t('staff.stats.error')} onRetry={() => void q.refetch()} />
        </div>
      ) : q.data && isEmptyDay(q.data) ? (
        <div className="rounded-lg border border-border bg-surface" data-testid="stats-empty">
          <EmptyState
            title={
              dept
                ? t('staff.stats.emptyDept', { dept: deptName(dept) })
                : t('staff.stats.emptyAll')
            }
            detail={t('staff.stats.emptyDetail')}
          />
        </div>
      ) : q.data ? (
        <StatsBody stats={q.data} />
      ) : null}
    </div>
  );
}

function Section({
  title,
  note,
  children,
  className,
  testId,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  const id = React.useId();
  return (
    <section
      aria-labelledby={id}
      className={`min-w-0 rounded-lg border border-border bg-surface ${className ?? ''}`}
      data-testid={testId}
    >
      <header className="border-b border-border px-4 py-2">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </header>
      {children}
    </section>
  );
}

/** A label / value list (dt above dd is too tall; one row each, numbers right-aligned). */
function Figures({ rows }: { rows: [string, React.ReactNode, string?][] }) {
  return (
    <dl className="divide-y divide-border px-4">
      {rows.map(([label, value, sub]) => (
        <div key={label} className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-base">{label}</dt>
          <dd className="text-right">
            <span className="text-base font-semibold tabular-nums">{value}</span>
            {sub ? <span className="ml-2 text-xs text-muted-foreground">{sub}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function GroupChip({ group }: { group: WaitGroup }) {
  return group === 'REVIEW' ? <LaneChip lane="REVIEW" /> : <BandChip band={group} />;
}

function StatsBody({ stats }: { stats: TodayStats }) {
  const t = useStaffT();
  const rows = waitChartRows(stats);
  const c = stats.counts;
  const tri = stats.triage;
  const nobodyCalled = rows.every((r) => r.called === 0);
  const block: StatsBlock = stats;

  return (
    <div className="flex flex-col gap-4">
      <Section title={t('staff.stats.patients')} testId="stats-counts">
        <dl className="flex flex-wrap gap-x-10 gap-y-2 px-4 py-3">
          {(['registered', 'seen', 'waiting', 'referred', 'emergency', 'noShows'] as const).map(
            (k) => (
              <div key={k} className="flex flex-col">
                <dt className="text-table text-muted-foreground">{t(`staff.stats.counts.${k}`)}</dt>
                <dd className="text-title font-semibold tabular-nums" data-testid={`count-${k}`}>
                  {c[k]}
                </dd>
              </div>
            ),
          )}
        </dl>
      </Section>

      <Section
        title={t('staff.stats.waits')}
        note={t('staff.stats.waitsNote')}
        testId="stats-waits"
      >
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_auto]">
          <Table aria-label={t('staff.stats.waits')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('staff.stats.col.group')}</TableHead>
                <TableHead numeric>{t('staff.stats.col.called')}</TableHead>
                <TableHead numeric>{t('staff.stats.col.avg')}</TableHead>
                <TableHead numeric>{t('staff.stats.col.max')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {WAIT_GROUPS.map((g) => {
                const w = block.waits[g];
                return (
                  <TableRow key={g} data-testid={`wait-${g}`}>
                    <TableCell>
                      <GroupChip group={g} />
                    </TableCell>
                    <TableCell numeric className="tabular-nums">
                      {w.called}
                    </TableCell>
                    <TableCell numeric className="tabular-nums">
                      {formatWait(w.avgMinutes)}
                    </TableCell>
                    <TableCell numeric className="tabular-nums">
                      {formatWait(w.maxMinutes)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="border-t border-border px-4 py-3 xl:border-t-0 xl:border-l">
            <h3 className="mb-1 text-table font-semibold">{t('staff.stats.chartTitle')}</h3>
            {nobodyCalled ? (
              <p className="py-6 text-table text-muted-foreground">{t('staff.stats.chartEmpty')}</p>
            ) : (
              <WaitChart rows={rows} />
            )}
          </div>
        </div>
      </Section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Section title={t('staff.stats.fairness')} testId="stats-fairness">
          <Figures
            rows={[
              [t('staff.stats.capped', { minutes: stats.maxWaitMinutes }), stats.capped],
              [t('staff.stats.bandChangesStaff'), stats.bandChanges.staff],
              [t('staff.stats.bandChangesDoctors'), stats.bandChanges.doctors],
              [t('staff.stats.specificCalls'), stats.specificCalls],
            ]}
          />
        </Section>
        <Section title={t('staff.stats.triage')} testId="stats-triage">
          <Figures
            rows={[
              ...(['HIGH', 'MEDIUM', 'LOW'] as const).map(
                (k): [string, React.ReactNode, string?] => [
                  t(`staff.stats.confidence.${k}`),
                  formatPct(tri.confidencePct[k]),
                  t('staff.stats.ofTriaged', { count: tri.total }),
                ],
              ),
              [t('staff.stats.fallback'), formatPct(tri.fallbackPct)],
              [t('staff.stats.llmNotUsed'), tri.llm.skipped],
            ]}
          />
        </Section>
        <Section title={t('staff.stats.consult')} testId="stats-consult">
          <Figures
            rows={[
              [
                t('staff.stats.consultNew'),
                formatWait(stats.consult.NEW.avgMinutes),
                t('staff.stats.consultCount', { count: stats.consult.NEW.count }),
              ],
              [
                t('staff.stats.consultReview'),
                formatWait(stats.consult.REVIEW.avgMinutes),
                t('staff.stats.consultCount', { count: stats.consult.REVIEW.count }),
              ],
            ]}
          />
        </Section>
      </div>
    </div>
  );
}

function StatsSkeleton() {
  const t = useStaffT();
  return (
    <div className="flex flex-col gap-4" aria-busy="true" data-testid="stats-loading">
      <div className="rounded-lg border border-border bg-surface px-4 py-3">
        <div className="flex gap-10">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-5 w-10" />
            </div>
          ))}
        </div>
      </div>
      <div className="rounded-lg border border-border bg-surface p-4">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="mb-3 h-4 w-full" />
        ))}
      </div>
      <span className="sr-only">{t('common.loading')}</span>
    </div>
  );
}
