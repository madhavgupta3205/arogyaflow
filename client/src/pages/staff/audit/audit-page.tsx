import { useSearchParams } from 'react-router-dom';
import { useAuditLog, useCatalogue } from '@/api/queries';
import type { AuditItem } from '@/api/types';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { useStaffT } from '@/i18n/use-staff-t';
import {
  AUDIT_FILTER_ACTIONS,
  auditDetail,
  pageCount,
  pageRange,
  parseAuditParams,
  type AuditQuery,
} from '@/lib/audit';
import { DEPT_CODES } from '@/lib/domain';
import { formatClock, formatDateTime, istDateKey } from '@/lib/format';

// §11.2g / §20.1 Audit: every audited action with who, what, which token and the reason.
// Filters (date range, action, dept) and the page live in the URL; 50 rows per page,
// newest first.

const COLS = 6;
const ALL = 'all';

export default function AuditPage() {
  const t = useStaffT();
  const [params, setParams] = useSearchParams();
  const today = istDateKey(new Date());
  const q = parseAuditParams(params, today);
  const log = useAuditLog(q);
  const catalogue = useCatalogue();
  const testName = (key: string) => catalogue.data?.find((c) => c.key === key)?.name ?? key;
  const oneDay = q.from === q.to;

  const update = (patch: Partial<AuditQuery>) => {
    const next = { ...q, page: 1, ...patch };
    const p = new URLSearchParams();
    if (next.from !== today) p.set('from', next.from);
    if (next.to !== today) p.set('to', next.to);
    if (next.action) p.set('action', next.action);
    if (next.dept) p.set('dept', next.dept);
    if (next.page > 1) p.set('page', String(next.page));
    setParams(p, { replace: true });
  };

  const data = log.data;
  const range = data ? pageRange(data.page, data.limit, data.total) : null;
  const pages = data ? pageCount(data.limit, data.total) : 1;
  const filtered = params.toString() !== '';

  return (
    <div className="flex flex-col gap-4">
      <form
        aria-label={t('staff.audit.filters')}
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => e.preventDefault()}
      >
        <Field label={t('staff.audit.from')} className="w-40">
          <Input
            type="date"
            value={q.from}
            max={today}
            onChange={(e) => e.target.value && update({ from: e.target.value })}
          />
        </Field>
        <Field label={t('staff.audit.to')} className="w-40">
          <Input
            type="date"
            value={q.to}
            max={today}
            onChange={(e) => e.target.value && update({ to: e.target.value })}
          />
        </Field>
        <Field label={t('staff.audit.action')} className="w-56">
          <Select
            value={q.action ?? ALL}
            onValueChange={(v) =>
              update({ action: v === ALL ? null : (v as AuditQuery['action']) })
            }
          >
            <SelectTrigger data-testid="audit-action">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('staff.audit.allActions')}</SelectItem>
              {AUDIT_FILTER_ACTIONS.map((a) => (
                <SelectItem key={a} value={a}>
                  {t(`staff.audit.actions.${a}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('staff.audit.dept')} className="w-48">
          <Select
            value={q.dept ?? ALL}
            onValueChange={(v) => update({ dept: v === ALL ? null : (v as AuditQuery['dept']) })}
          >
            <SelectTrigger data-testid="audit-dept">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('staff.audit.allDepts')}</SelectItem>
              {DEPT_CODES.map((d) => (
                <SelectItem key={d} value={d}>
                  {t(`domain.dept.${d}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {filtered ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => setParams(new URLSearchParams(), { replace: true })}
          >
            {t('staff.audit.clear')}
          </Button>
        ) : null}
      </form>

      <div className="rounded-lg border border-border bg-surface">
        <Table aria-label={t('staff.titles.audit')} data-testid="audit-table">
          <TableHeader>
            <TableRow>
              <TableHead className={oneDay ? 'w-20' : 'w-32'}>
                {t('staff.audit.col.time')}
              </TableHead>
              <TableHead className="w-56">{t('staff.audit.col.who')}</TableHead>
              <TableHead className="w-60">{t('staff.audit.col.action')}</TableHead>
              <TableHead className="w-24">{t('staff.audit.col.token')}</TableHead>
              <TableHead>{t('staff.audit.col.what')}</TableHead>
              <TableHead className="w-[24%]">{t('staff.audit.col.reason')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {log.isPending ? (
              <TableSkeletonRows rows={8} columns={COLS} />
            ) : log.isError && !data ? (
              <TableErrorRow
                columns={COLS}
                message={t('staff.audit.error')}
                onRetry={() => void log.refetch()}
              />
            ) : !data || data.items.length === 0 ? (
              <TableEmptyRow
                columns={COLS}
                title={t('staff.audit.empty')}
                detail={t('staff.audit.emptyDetail')}
              />
            ) : (
              data.items.map((item) => (
                <AuditRow key={item._id} item={item} oneDay={oneDay} testName={testName} />
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {data && range ? (
        <nav
          aria-label={t('staff.audit.pagination')}
          className="flex items-center justify-between gap-3"
        >
          <p className="text-table text-muted-foreground tabular-nums" data-testid="audit-range">
            {t('staff.audit.range', range)}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={q.page <= 1}
              onClick={() => update({ page: q.page - 1 })}
            >
              {t('staff.audit.previous')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={q.page >= pages}
              onClick={() => update({ page: q.page + 1 })}
            >
              {t('staff.audit.next')}
            </Button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}

function AuditRow({
  item,
  oneDay,
  testName,
}: {
  item: AuditItem;
  oneDay: boolean;
  testName: (key: string) => string;
}) {
  const t = useStaffT();
  const detail = auditDetail(item, testName);
  return (
    <TableRow data-testid="audit-row">
      <TableCell className="whitespace-nowrap tabular-nums">
        {oneDay ? formatClock(item.at) : formatDateTime(item.at)}
      </TableCell>
      <TableCell>
        <span className="font-semibold">{item.actorName ?? t('staff.audit.unknownActor')}</span>{' '}
        <span className="text-muted-foreground">· {t(`domain.role.${item.actorRole}`)}</span>
      </TableCell>
      <TableCell>
        <span className="flex flex-wrap items-center gap-1.5">
          {t(`staff.audit.actions.${item.action}`)}
          {item.isSimulated ? (
            <span className="rounded-md border border-border px-1.5 text-xs text-muted-foreground">
              {t('staff.audit.simulated')}
            </span>
          ) : null}
        </span>
      </TableCell>
      <TableCell className="whitespace-nowrap tabular-nums">
        {item.token ??
          (item.deptCode ? t(`domain.dept.${item.deptCode}`) : t('staff.audit.system'))}
      </TableCell>
      <TableCell>{detail ? t(`staff.audit.detail.${detail.key}`, detail.vars) : null}</TableCell>
      <TableCell className="text-muted-foreground">{item.reason ?? ''}</TableCell>
    </TableRow>
  );
}
