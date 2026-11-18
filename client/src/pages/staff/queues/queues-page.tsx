import * as React from 'react';
import { InfoIcon, PencilIcon } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useDepartments, useQueue } from '@/api/queries';
import type { CalledRow, QueueRow, QueueView } from '@/api/types';
import { BandChip, StatusChip, TagChip } from '@/components/chips';
import { Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useStaffT } from '@/i18n/use-staff-t';
import { DEPT_CODES, type Band, type DeptCode, type Lane } from '@/lib/domain';
import { rowTags } from '@/lib/queue';
import { cn } from '@/lib/utils';
import { ChangeBandDialog } from '@/components/change-band-dialog';
import { VisitDetailsDialog } from './visit-details-dialog';

// §11.2b Queues: tabs per department; New lane (computed order) and Review lane;
// counters; row actions Change band (reason) and View details. Every lane is a query on
// Visit computed by the server at request time (§7.1, §7.2).

function isDept(v: string | null): v is DeptCode {
  return v !== null && (DEPT_CODES as readonly string[]).includes(v);
}

export default function QueuesPage() {
  const t = useStaffT();
  const [params, setParams] = useSearchParams();
  const departments = useDepartments();
  const dept: DeptCode = isDept(params.get('dept')) ? (params.get('dept') as DeptCode) : 'M';
  const detailsId = params.get('visit');
  const [bandTarget, setBandTarget] = React.useState<{
    id: string;
    token: string;
    band: Band;
  } | null>(null);

  const deptName = (d: DeptCode) =>
    departments.data?.find((x) => x.code === d)?.name ?? t(`domain.dept.${d}`);

  const setDept = (d: string) => {
    const next = new URLSearchParams(params);
    next.set('dept', d);
    next.delete('visit');
    setParams(next, { replace: true });
  };
  const openDetails = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('visit', id);
    else next.delete('visit');
    setParams(next, { replace: true });
  };

  return (
    <>
      <Tabs value={dept} onValueChange={setDept}>
        <TabsList aria-label={t('staff.queues.deptTabs')}>
          {DEPT_CODES.map((d) => (
            <TabsTrigger key={d} value={d}>
              {deptName(d)}
            </TabsTrigger>
          ))}
        </TabsList>
        {DEPT_CODES.map((d) => (
          <TabsContent key={d} value={d} className="pt-4">
            {d === dept ? (
              <DeptQueue
                dept={d}
                deptName={deptName(d)}
                onChangeBand={setBandTarget}
                onDetails={openDetails}
              />
            ) : null}
          </TabsContent>
        ))}
      </Tabs>
      <ChangeBandDialog target={bandTarget} onClose={() => setBandTarget(null)} />
      <VisitDetailsDialog id={detailsId} onClose={() => openDetails(null)} />
    </>
  );
}

interface RowHandlers {
  onChangeBand: (t: { id: string; token: string; band: Band }) => void;
  onDetails: (id: string) => void;
}

function DeptQueue({
  dept,
  deptName,
  ...handlers
}: { dept: DeptCode; deptName: string } & RowHandlers) {
  const t = useStaffT();
  const q = useQueue(dept);
  const view = q.data;
  const c = view?.counters;

  return (
    <div className="flex flex-col gap-4">
      <dl
        aria-label={deptName}
        className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-base"
        data-testid="queue-counters"
      >
        {(
          [
            ['waiting', c ? c.newWaiting + c.reviewWaiting : null],
            ['called', c?.called ?? null],
            ['inConsult', c?.inConsult ?? null],
            ['doctorsAvailable', c?.doctorsAvailable ?? null],
          ] as const
        ).map(([k, n]) => (
          <div key={k} className="flex items-baseline gap-2">
            <dt className="text-muted-foreground">{t(`staff.queues.counters.${k}`)}</dt>
            <dd className="text-title font-semibold tabular-nums">{n ?? t('common.dash')}</dd>
          </div>
        ))}
      </dl>
      {c?.paused ? (
        <Notice tone="warning">{t('staff.queues.paused', { dept: deptName })}</Notice>
      ) : null}

      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
        <LaneTable
          lane="NEW"
          title={t('staff.queues.newLane')}
          view={view}
          q={q}
          empty={t('staff.queues.emptyNew', { dept: deptName })}
          {...handlers}
        />
        <LaneTable
          lane="REVIEW"
          title={t('staff.queues.reviewLane')}
          view={view}
          q={q}
          empty={t('staff.queues.emptyReview', { dept: deptName })}
          {...handlers}
        />
      </div>
    </div>
  );
}

const COLS = 9;

function LaneTable({
  lane,
  title,
  view,
  q,
  empty,
  onChangeBand,
  onDetails,
}: {
  lane: Lane;
  title: string;
  view: QueueView | undefined;
  q: ReturnType<typeof useQueue>;
  empty: string;
} & RowHandlers) {
  const t = useStaffT();
  const waiting = view ? (lane === 'NEW' ? view.newLane : view.reviewLane) : [];
  const called = view ? view.called.filter((r) => r.lane === lane) : [];
  const id = `lane-${lane}`;
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-lg border border-border bg-surface">
      <h2
        id={id}
        className="flex items-center gap-2 border-b border-border px-3 py-2 text-base font-semibold"
      >
        {title}
        {view ? (
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {waiting.length}
          </span>
        ) : null}
      </h2>
      <Table data-testid={`lane-${lane}`}>
        <TableHeader>
          <TableRow>
            <TableHead numeric className="w-8">
              {t('staff.queues.col.pos')}
            </TableHead>
            <TableHead className="w-16">{t('staff.queues.col.token')}</TableHead>
            <TableHead className="w-[30%]">{t('staff.queues.col.name')}</TableHead>
            <TableHead numeric className="w-10">
              {t('staff.queues.col.age')}
            </TableHead>
            <TableHead className="w-20">{t('staff.queues.col.band')}</TableHead>
            <TableHead>{t('staff.queues.col.tags')}</TableHead>
            <TableHead numeric className="w-16">
              {t('staff.queues.col.waited')}
            </TableHead>
            <TableHead>{t('staff.queues.col.status')}</TableHead>
            <TableHead className="w-[72px]">
              <span className="sr-only">{t('staff.queues.col.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {q.isPending ? (
            <TableSkeletonRows rows={4} columns={COLS} />
          ) : q.isError && !view ? (
            <TableErrorRow
              columns={COLS}
              message={t('staff.queues.error')}
              onRetry={() => void q.refetch()}
            />
          ) : waiting.length === 0 && called.length === 0 ? (
            <TableEmptyRow columns={COLS} title={empty} />
          ) : (
            <>
              {called.map((r) => (
                <QueueRowView
                  key={r.id}
                  row={r}
                  position={null}
                  onChangeBand={onChangeBand}
                  onDetails={onDetails}
                />
              ))}
              {waiting.map((r, i) => (
                <QueueRowView
                  key={r.id}
                  row={r}
                  position={i + 1}
                  onChangeBand={onChangeBand}
                  onDetails={onDetails}
                />
              ))}
            </>
          )}
        </TableBody>
      </Table>
    </section>
  );
}

function QueueRowView({
  row,
  position,
  onChangeBand,
  onDetails,
}: { row: QueueRow | CalledRow; position: number | null } & RowHandlers) {
  const t = useStaffT();
  const token = row.token ?? t('common.dash');
  const room = 'roomName' in row ? row.roomName : null;
  return (
    <TableRow
      data-testid="queue-row"
      data-token={row.token ?? ''}
      className={cn(row.status === 'CALLED' && 'bg-surface-subtle')}
    >
      <TableCell numeric>{position ?? t('common.dash')}</TableCell>
      <TableCell className="font-mono font-semibold whitespace-nowrap">{token}</TableCell>
      <TableCell className="max-w-0">
        <span className="block truncate" title={row.patient?.name}>
          {row.patient?.name ?? t('common.dash')}
        </span>
      </TableCell>
      <TableCell numeric>{row.patient?.age ?? t('common.dash')}</TableCell>
      <TableCell>
        <BandChip band={row.band} />
      </TableCell>
      <TableCell>
        <span className="flex flex-wrap gap-1">
          {rowTags(row).map((tag) => (
            <TagChip key={tag} tag={tag} />
          ))}
        </span>
      </TableCell>
      <TableCell numeric>{t('common.minutes', { count: row.waitMinutes })}</TableCell>
      <TableCell>
        <span className="flex flex-wrap items-center gap-1 whitespace-nowrap">
          <StatusChip kind="visit" status={row.status} />
          {room ? (
            <span className="text-table font-semibold">{t('staff.queues.calledTo', { room })}</span>
          ) : null}
        </span>
      </TableCell>
      <TableCell className="px-1">
        <span className="flex justify-end">
          <Button
            variant="ghost"
            size="icon-sm"
            title={t('staff.queues.changeBand')}
            aria-label={`${t('staff.queues.changeBand')} ${token}`}
            onClick={() => onChangeBand({ id: row.id, token, band: row.band })}
          >
            <PencilIcon strokeWidth={1.75} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title={t('staff.queues.viewDetails')}
            aria-label={`${t('staff.queues.viewDetails')} ${token}`}
            onClick={() => onDetails(row.id)}
          >
            <InfoIcon strokeWidth={1.75} />
          </Button>
        </span>
      </TableCell>
    </TableRow>
  );
}
