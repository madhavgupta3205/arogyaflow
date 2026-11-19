import type { UseQueryResult } from '@tanstack/react-query';
import type { WorklistItem } from '@/api/types';
import { BandChip } from '@/components/chips';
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
import { formatOrderedAt, worklistEmptyKey, type WorklistFilter } from '@/lib/diagnostics';
import { minutesBetween } from '@/lib/format';
import { waitingText } from './waiting-text';

// §9.4 worklist: token (with the visit's band chip, approved for Prompt 8), patient name,
// age, test, ordering doctor, ordered time, waiting time. Rows stay in the server's
// §9.4 order. The token is the row's button (keyboard), the row is also clickable.

const COLUMNS = 7;

export function WorklistTable({
  query,
  rows,
  filter,
  testName,
  now,
  onOpen,
}: {
  query: UseQueryResult<WorklistItem[]>;
  rows: WorklistItem[];
  filter: WorklistFilter;
  /** Name of the filtered test type, for the empty line. */
  testName: string | null;
  now: Date;
  onOpen: (item: WorklistItem) => void;
}) {
  const t = useStaffT();
  const empty = worklistEmptyKey(filter);
  const category = t(`diagnostics.category.${filter.category}`);

  return (
    <Table data-testid="worklist" aria-label={t('diagnostics.worklist.label')}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('diagnostics.worklist.cols.token')}</TableHead>
          <TableHead>{t('diagnostics.worklist.cols.patient')}</TableHead>
          <TableHead numeric>{t('diagnostics.worklist.cols.age')}</TableHead>
          <TableHead>{t('diagnostics.worklist.cols.test')}</TableHead>
          <TableHead>{t('diagnostics.worklist.cols.doctor')}</TableHead>
          <TableHead numeric>{t('diagnostics.worklist.cols.ordered')}</TableHead>
          <TableHead numeric>{t('diagnostics.worklist.cols.waiting')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {query.isPending ? (
          <TableSkeletonRows columns={COLUMNS} />
        ) : query.isError && !query.data ? (
          <TableErrorRow
            columns={COLUMNS}
            message={t('diagnostics.worklist.error')}
            onRetry={() => void query.refetch()}
          />
        ) : rows.length === 0 ? (
          <TableEmptyRow
            columns={COLUMNS}
            title={t(`diagnostics.worklist.${empty.key}`, {
              category,
              test: testName ?? '',
              query: filter.query.trim(),
            })}
            detail={t(`diagnostics.worklist.${empty.detailKey}`)}
          />
        ) : (
          rows.map((row) => (
            <TableRow
              key={row.orderId}
              data-testid="worklist-row"
              data-token={row.token}
              data-test={row.testKey}
              className="cursor-pointer"
              onClick={() => onOpen(row)}
            >
              <TableCell className="whitespace-nowrap">
                <span className="flex items-center gap-2">
                  <button
                    type="button"
                    className="-mx-0.5 rounded-sm px-0.5 font-semibold tabular-nums underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={t('diagnostics.worklist.open', {
                      test: row.testName,
                      token: row.token,
                    })}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(row);
                    }}
                  >
                    {row.token}
                  </button>
                  <BandChip band={row.band} />
                </span>
              </TableCell>
              <TableCell className="max-w-[220px] truncate" title={row.patient?.name}>
                {row.patient?.name ?? (
                  <span className="text-muted-foreground">
                    {t('diagnostics.worklist.unknownPatient')}
                  </span>
                )}
              </TableCell>
              <TableCell numeric>{row.patient?.age ?? '–'}</TableCell>
              <TableCell className="whitespace-nowrap">{row.testName}</TableCell>
              <TableCell className="max-w-[160px] truncate" title={row.orderedBy ?? undefined}>
                {row.orderedBy ?? '–'}
              </TableCell>
              <TableCell numeric>{formatOrderedAt(row.orderedAt, now)}</TableCell>
              <TableCell numeric>{waitingText(t, minutesBetween(row.orderedAt, now))}</TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
