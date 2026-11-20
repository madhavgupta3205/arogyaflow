import { useCompletedToday } from '@/api/queries';
import { StatusChip } from '@/components/chips';
import type { TestCategory } from '@/api/types';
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

// §11.4 "Recently completed (today)", newest first, for the open tab
// (§17 addition, Prompt 8: GET /tests/completed-today).

const COLUMNS = 5;

export function RecentList({ category }: { category: TestCategory }) {
  const t = useStaffT();
  const query = useCompletedToday(category);
  const rows = query.data ?? [];
  const words = t(`diagnostics.category.${category}`);

  return (
    <section aria-labelledby="recent-heading" className="flex flex-col">
      <h2 id="recent-heading" className="px-4 pt-4 pb-2 text-base font-semibold">
        {t('diagnostics.recent.label')}
      </h2>
      <Table data-testid="recent-list" aria-labelledby="recent-heading">
        <TableHeader>
          <TableRow>
            <TableHead>{t('diagnostics.recent.cols.token')}</TableHead>
            <TableHead>{t('diagnostics.recent.cols.patient')}</TableHead>
            <TableHead>{t('diagnostics.recent.cols.test')}</TableHead>
            <TableHead numeric>{t('diagnostics.recent.cols.completed')}</TableHead>
            <TableHead numeric>{t('diagnostics.recent.cols.files')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {query.isPending ? (
            <TableSkeletonRows columns={COLUMNS} rows={3} />
          ) : query.isError && !query.data ? (
            <TableErrorRow
              columns={COLUMNS}
              message={t('diagnostics.recent.error')}
              onRetry={() => void query.refetch()}
            />
          ) : rows.length === 0 ? (
            <TableEmptyRow
              columns={COLUMNS}
              title={t('diagnostics.recent.empty', { category: words })}
              detail={t('diagnostics.recent.emptyDetail')}
            />
          ) : (
            rows.map((row) => (
              <TableRow
                key={row.orderId}
                data-testid="recent-row"
                data-token={row.token}
                data-test={row.testKey}
              >
                <TableCell className="font-semibold whitespace-nowrap tabular-nums">
                  {row.token}
                </TableCell>
                <TableCell className="max-w-[260px] truncate" title={row.patient?.name}>
                  {row.patient?.name ?? '–'}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    {row.testName}
                    {/* §11.4: the fusion chip on the MRI/PET rows of a fused visit. */}
                    {(row.testKey === 'MRI' || row.testKey === 'PET') &&
                    row.fusionStatus !== 'NOT_APPLICABLE' ? (
                      <StatusChip kind="fusion" status={row.fusionStatus} />
                    ) : null}
                  </span>
                </TableCell>
                <TableCell numeric>{formatClock(row.completedAt)}</TableCell>
                <TableCell numeric>{row.fileCount}</TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </section>
  );
}
