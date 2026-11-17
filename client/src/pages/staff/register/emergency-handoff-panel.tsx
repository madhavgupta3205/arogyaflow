import { useHandoff } from '@/api/queries';
import { CollapsiblePanel } from '@/components/ui/collapsible-panel';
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
import { formatClock } from '@/lib/format';

// §11.2 Emergency handoff: collapsible panel on Register listing today's redirected
// patients (time, name, red flags, staff).

const COLS = 5;

export function EmergencyHandoffPanel() {
  const t = useStaffT();
  const q = useHandoff();
  const items = q.data ?? [];
  return (
    <CollapsiblePanel
      title={t('staff.register.handoff.title')}
      meta={q.data ? t('staff.register.handoff.count', { count: items.length }) : undefined}
      defaultOpen
    >
      <Table aria-label={t('staff.register.handoff.title')}>
        <TableHeader>
          <TableRow>
            <TableHead className="w-20">{t('staff.register.handoff.time')}</TableHead>
            <TableHead>{t('staff.register.handoff.name')}</TableHead>
            <TableHead className="w-16">{t('staff.register.handoff.dept')}</TableHead>
            <TableHead>{t('staff.register.handoff.redFlags')}</TableHead>
            <TableHead>{t('staff.register.handoff.staff')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {q.isPending ? (
            <TableSkeletonRows rows={2} columns={COLS} />
          ) : q.isError && !q.data ? (
            <TableErrorRow
              columns={COLS}
              message={t('staff.register.handoff.error')}
              onRetry={() => void q.refetch()}
            />
          ) : items.length === 0 ? (
            <TableEmptyRow columns={COLS} title={t('staff.register.handoff.empty')} />
          ) : (
            items.map((i) => (
              <TableRow key={i.visitId}>
                <TableCell numeric className="text-left">
                  {formatClock(i.at)}
                </TableCell>
                <TableCell className="max-w-[260px]">
                  <span className="block truncate" title={i.patient?.name}>
                    {i.patient?.name ?? t('common.dash')}
                  </span>
                </TableCell>
                <TableCell>{i.deptCode}</TableCell>
                <TableCell>
                  {i.redFlags.map((f) => t(`redFlag.keys.${f}`)).join(', ') || t('common.dash')}
                </TableCell>
                <TableCell>{i.staffName ?? t('common.dash')}</TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </CollapsiblePanel>
  );
}
