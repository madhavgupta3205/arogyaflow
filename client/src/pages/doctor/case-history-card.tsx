import { ArrowUpRightIcon, TriangleAlertIcon } from 'lucide-react';
import { useCaseHistory } from '@/api/queries';
import type { CaseFacts, CaseRefLink, CaseTimelineEntry, Visit } from '@/api/types';
import { StatusChip } from '@/components/chips';
import { ErrorState, LoadingLines, Notice } from '@/components/page-state';
import { CollapsiblePanel } from '@/components/ui/collapsible-panel';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useStaffT } from '@/i18n/use-staff-t';
import {
  caseHistoryState,
  countsLine,
  formatDay,
  notRecordedText,
  openItemText,
  timelineGroups,
} from '@/lib/case-history';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { HistoryNav } from './history-nav';

// PRD §8A.7, structured part only (Prompt 12): counts, open items, visit timeline, tests
// history and "not recorded", all built by code from the records (§8A.5). Every line has a
// visit-ref chip that expands that visit in History. The AI overview / key points / advice
// (§8A.6) are Phase 2 and will slot in above "Open items" with the same chips.

export function CaseHistoryCard({
  visitId,
  history,
  nav,
}: {
  visitId: string;
  /** The History list's visits: a chip is only live if its visit is there (AC29). */
  history: readonly Visit[] | undefined;
  nav: HistoryNav;
}) {
  const t = useStaffT();
  const q = useCaseHistory(visitId);
  const state = caseHistoryState(q);
  const facts = q.data?.facts ?? null;
  const inHistory = new Set((history ?? []).map((v) => v._id));

  return (
    <section aria-label={t('doctor.caseHistory.title')} data-testid="case-history">
      <CollapsiblePanel
        defaultOpen
        title={t('doctor.caseHistory.title')}
        meta={
          facts ? t('doctor.caseHistory.visitsMeta', { count: facts.counts.visits }) : undefined
        }
      >
        {state === 'loading' ? (
          <LoadingLines lines={4} />
        ) : state === 'error' ? (
          <ErrorState
            className="py-4"
            message={t('doctor.caseHistory.error')}
            onRetry={() => void q.refetch()}
          />
        ) : state === 'olderOnly' && facts ? (
          <div className="px-4 py-3 text-table text-muted-foreground" data-testid="case-older-only">
            <p>{t('doctor.caseHistory.olderOnly')}</p>
            <p data-testid="case-omitted">
              {t('doctor.caseHistory.omitted', { count: facts.counts.omitted })}
            </p>
          </div>
        ) : state === 'firstVisit' || !facts ? (
          <p className="px-4 py-3 text-table text-muted-foreground" data-testid="case-first-visit">
            {t('doctor.caseHistory.firstVisit')}
          </p>
        ) : (
          <CaseHistoryFacts
            facts={facts}
            chip={(ref, id, date) => (
              <VisitRefChip
                key={`${ref}-${id}`}
                refLabel={ref}
                date={date}
                available={inHistory.has(id)}
                onShow={() => nav.show(id)}
              />
            )}
          />
        )}
      </CollapsiblePanel>
    </section>
  );
}

export type ChipFn = (ref: string, visitId: string, date: string) => React.ReactNode;

export function CaseHistoryFacts({ facts, chip }: { facts: CaseFacts; chip: ChipFn }) {
  const t = useStaffT();
  const deptName = (code: string) => t(`domain.dept.${code}`);
  const dateOf = new Map(facts.timeline.map((e) => [e.visitId, e.date]));
  const chipFor = (ref: string, visitId: string) => chip(ref, visitId, dateOf.get(visitId) ?? '');
  const c = facts.counts;

  return (
    <div className="flex flex-col gap-4 px-4 py-3">
      <div>
        <p className="text-base" data-testid="case-counts">
          {countsLine(c, deptName)}
        </p>
        {c.omitted > 0 ? (
          <p className="mt-0.5 text-table text-muted-foreground" data-testid="case-omitted">
            {t('doctor.caseHistory.omitted', { count: c.omitted })}
          </p>
        ) : null}
      </div>

      {facts.openItems.length ? (
        <Notice tone="warning" data-testid="case-open-items">
          <p className="flex items-center gap-1.5 font-semibold">
            <TriangleAlertIcon className="size-4" strokeWidth={1.75} aria-hidden="true" />
            {t('doctor.caseHistory.openTitle')}
          </p>
          <ul className="mt-1 flex flex-col gap-1 text-table">
            {facts.openItems.map((item, i) => {
              const text = openItemText(item, deptName);
              return (
                <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    {t(text.key, text.params ?? {})}
                    {item.kind === 'RED_FLAG' && item.redFlags.length
                      ? ` ${item.redFlags.map((k) => t(`redFlag.keys.${k}`)).join(', ')}`
                      : null}
                  </span>
                  {chipFor(item.ref, item.visitId)}
                </li>
              );
            })}
          </ul>
        </Notice>
      ) : (
        <p className="text-table text-muted-foreground" data-testid="case-open-items">
          {t('doctor.caseHistory.noOpen')}
        </p>
      )}

      <div>
        <h4 className="mb-1 text-table font-semibold">{t('doctor.caseHistory.visitsTitle')}</h4>
        <Table data-testid="case-timeline">
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">{t('doctor.caseHistory.col.date')}</TableHead>
              <TableHead className="w-44">{t('doctor.caseHistory.col.visit')}</TableHead>
              <TableHead>{t('doctor.caseHistory.col.outcome')}</TableHead>
              <TableHead>{t('doctor.caseHistory.col.complaint')}</TableHead>
              <TableHead className="w-16 text-right">
                {t('doctor.caseHistory.col.source')}
              </TableHead>
            </TableRow>
          </TableHeader>
          {timelineGroups(facts.timeline).map((group) => (
            // One tbody per referral chain (E34): rows of a chain share a left rule.
            <TableBody key={group[0]!.chain} data-chain={group[0]!.chain}>
              {group.map((e, i) => (
                <TableRow
                  key={e.visitId}
                  data-testid="case-timeline-row"
                  className={cn(
                    'align-top hover:bg-transparent',
                    group.length > 1 && i < group.length - 1 && 'border-b-0',
                  )}
                >
                  {/* The rule sits on the cell: TableBody clears the last row's borders. */}
                  <TableCell
                    className={cn(
                      'py-2 tabular-nums whitespace-nowrap',
                      group.length > 1 && 'border-l-2 border-l-input',
                    )}
                  >
                    {formatDay(e.date)}
                  </TableCell>
                  <TableCell className="py-2">
                    {deptName(e.dept)}
                    {e.doctor ? (
                      <span className="block text-xs text-muted-foreground">{e.doctor}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="py-2">
                    <Outcome entry={e} deptName={deptName} chip={chipFor} />
                  </TableCell>
                  <TableCell className="py-2">
                    {e.chiefComplaint ?? <span className="text-muted-foreground">–</span>}
                  </TableCell>
                  <TableCell className="py-2 text-right">{chipFor(e.ref, e.visitId)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          ))}
        </Table>
      </div>

      <div>
        <h4 className="mb-1 text-table font-semibold">{t('doctor.caseHistory.testsTitle')}</h4>
        {facts.tests.length ? (
          <Table data-testid="case-tests">
            <TableHeader>
              <TableRow>
                <TableHead>{t('doctor.caseHistory.col.test')}</TableHead>
                <TableHead className="w-28">{t('doctor.caseHistory.col.ordered')}</TableHead>
                <TableHead className="w-28">{t('doctor.caseHistory.col.status')}</TableHead>
                <TableHead>{t('doctor.caseHistory.col.result')}</TableHead>
                <TableHead className="w-16 text-right">
                  {t('doctor.caseHistory.col.source')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {facts.tests.map((x) => (
                <TableRow key={x.orderId} className="align-top hover:bg-transparent">
                  <TableCell className="py-2">{x.name}</TableCell>
                  <TableCell className="py-2 tabular-nums whitespace-nowrap">
                    {formatDate(x.orderedAt)}
                  </TableCell>
                  <TableCell className="py-2">
                    <StatusChip kind="test" status={x.status} />
                  </TableCell>
                  <TableCell className="py-2">
                    {x.resultNote ??
                      (x.cancelReason ? (
                        t('doctor.caseHistory.cancelled', { reason: x.cancelReason })
                      ) : (
                        <span className="text-muted-foreground">
                          {x.status === 'COMPLETED' ? t('doctor.caseHistory.noResultNote') : '–'}
                        </span>
                      ))}
                    {x.fileCount ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {t('doctor.caseHistory.files', { count: x.fileCount })}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="py-2 text-right">{chipFor(x.ref, x.visitId)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-table text-muted-foreground">{t('doctor.caseHistory.noTests')}</p>
        )}
      </div>

      {facts.notRecorded.length ? (
        <p
          className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-table text-muted-foreground"
          data-testid="case-not-recorded"
        >
          <span className="font-semibold">{t('doctor.caseHistory.notRecordedTitle')}</span>
          {facts.notRecorded.map((n, i) => {
            const text = notRecordedText(n);
            return (
              <span key={i} className="inline-flex items-center gap-1">
                {t(text.key, text.params ?? {})}
                {chipFor(n.ref, n.visitId)}
                {i < facts.notRecorded.length - 1 ? <span aria-hidden="true">·</span> : null}
              </span>
            );
          })}
        </p>
      ) : null}

      <p className="text-xs text-muted-foreground">{t('doctor.caseHistory.sourceNote')}</p>
    </div>
  );
}

function Outcome({
  entry: e,
  deptName,
  chip,
}: {
  entry: CaseTimelineEntry;
  deptName: (code: string) => string;
  chip: (ref: string, visitId: string) => React.ReactNode;
}) {
  const t = useStaffT();
  const link = (l: CaseRefLink, key: string) => (
    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
      {t(key, { dept: deptName(l.dept) })}
      {l.ref ? chip(l.ref, l.visitId) : null}
    </span>
  );
  return (
    <>
      {e.outcome
        ? t(`domain.outcome.${e.outcome}`)
        : t('doctor.caseHistory.stillOpen', { status: t(`domain.visitStatus.${e.status}`) })}
      {e.referredTo
        ? link(
            e.referredTo,
            e.referredTo.current
              ? 'doctor.caseHistory.referredToNow'
              : 'doctor.caseHistory.referredTo',
          )
        : null}
      {e.referredFrom ? link(e.referredFrom, 'doctor.caseHistory.referredFrom') : null}
    </>
  );
}

/** `[V2 ↗]`: expands visit V2 in History and scrolls to it (§8A.7). */
export function VisitRefChip({
  refLabel,
  date,
  available,
  onShow,
}: {
  refLabel: string;
  date: string;
  available: boolean;
  onShow: () => void;
}) {
  const t = useStaffT();
  const label = available
    ? t('doctor.caseHistory.chipLabel', { ref: refLabel, date: date ? formatDay(date) : '' })
    : t('doctor.caseHistory.chipMissing', { ref: refLabel });
  return (
    <button
      type="button"
      data-testid="visit-ref-chip"
      data-ref={refLabel}
      onClick={onShow}
      disabled={!available}
      aria-label={label}
      title={label}
      className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-0.5 rounded-md border border-border bg-surface px-1.5 text-2xs font-semibold text-foreground tabular-nums outline-none hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground"
    >
      {refLabel}
      <ArrowUpRightIcon className="size-3" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}
