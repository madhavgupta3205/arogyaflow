import * as React from 'react';
import { useCatalogue } from '@/api/queries';
import type { TestOrder, Visit, VisitNotes } from '@/api/types';
import { StatusChip } from '@/components/chips';
import { CollapsiblePanel } from '@/components/ui/collapsible-panel';
import { useStaffT } from '@/i18n/use-staff-t';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { HistoryNav } from './history-nav';
import { Fact, Facts } from './visit-parts';

// §11.3 History: previous visits (date, dept, doctor, outcome, advice; click to expand).
// GET /visits/:id returns them newest first for a DOCTOR (§4.2). Open/closed state comes
// from `nav` so a case history chip can expand a visit and scroll to it (§8A.7).

function adviceOf(v: Visit): string | undefined {
  return v.review?.advice?.trim() || v.consult?.advice?.trim() || undefined;
}

export function PatientHistory({
  history,
  historyTests,
  doctorName,
  nav,
}: {
  history: readonly Visit[] | undefined;
  historyTests: readonly TestOrder[] | undefined;
  doctorName: (id: string) => string | null;
  nav: HistoryNav;
}) {
  const t = useStaffT();
  const itemRefs = React.useRef(new Map<string, HTMLLIElement>());
  const { target } = nav;
  React.useEffect(() => {
    if (!target) return;
    // After the item has expanded: bring it into view and put focus on its header.
    const raf = requestAnimationFrame(() => {
      const el = itemRefs.current.get(target.visitId);
      if (!el) return;
      // Instant jump (arogya-ui §1: no motion beyond 150 ms); the 2 s outline is the cue.
      el.scrollIntoView({ block: 'center', behavior: 'auto' });
      el.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [target]);
  const catalogue = useCatalogue();
  const testName = (key: string) => catalogue.data?.find((c) => c.key === key)?.name ?? key;
  const items = history ?? [];
  return (
    <section aria-labelledby="history-title" data-testid="patient-history">
      <h3 id="history-title" className="mb-2 text-base font-semibold">
        {t('doctor.consult.history.title')}
        <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
          {items.length}
        </span>
      </h3>
      {items.length === 0 ? (
        <p className="text-table text-muted-foreground">{t('doctor.consult.history.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((v) => {
            const doctor = v.doctorId ? doctorName(v.doctorId) : null;
            const advice = adviceOf(v);
            const tests = (historyTests ?? []).filter((x) => x.visitId === v._id);
            return (
              <li
                key={v._id}
                data-testid="history-item"
                data-visit-id={v._id}
                className="scroll-mt-4"
                ref={(el) => {
                  if (el) itemRefs.current.set(v._id, el);
                  else itemRefs.current.delete(v._id);
                }}
              >
                <CollapsiblePanel
                  open={nav.openIds.has(v._id)}
                  onOpenChange={(open) => nav.setOpen(v._id, open)}
                  className={cn(nav.highlightId === v._id && 'ring-2 ring-ring ring-offset-1')}
                  title={
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      <span className="tabular-nums">{formatDate(v.arrivalAt)}</span>
                      <span className="font-normal text-muted-foreground">
                        {[t(`domain.dept.${v.deptCode}`), doctor].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  }
                  meta={
                    v.outcome
                      ? t(`domain.outcome.${v.outcome}`)
                      : t('doctor.consult.history.open', {
                          status: t(`domain.visitStatus.${v.status}`),
                        })
                  }
                >
                  <div className="px-4 py-3">
                    <Facts>
                      <NotesFacts notes={v.consult} />
                      {v.lane === 'REVIEW' || v.review?.notes || v.review?.advice ? (
                        <NotesFacts notes={v.review} />
                      ) : null}
                      {advice ? null : (
                        <Fact label={t('doctor.consult.history.advice')} wide>
                          <span className="text-muted-foreground">
                            {t('doctor.consult.history.noNotes')}
                          </span>
                        </Fact>
                      )}
                      {tests.length ? (
                        <Fact label={t('doctor.consult.history.tests')} wide>
                          <span className="flex flex-wrap items-center gap-2">
                            {tests.map((x) => (
                              <span key={x._id} className="flex items-center gap-1">
                                {testName(x.testKey)}
                                <StatusChip kind="test" status={x.status} />
                              </span>
                            ))}
                          </span>
                        </Fact>
                      ) : null}
                    </Facts>
                  </div>
                </CollapsiblePanel>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function NotesFacts({ notes }: { notes: VisitNotes | undefined }) {
  const t = useStaffT();
  if (!notes) return null;
  return (
    <>
      {notes.chiefComplaint ? (
        <Fact label={t('doctor.consult.history.chiefComplaint')} wide>
          {notes.chiefComplaint}
        </Fact>
      ) : null}
      {notes.notes ? (
        <Fact label={t('doctor.consult.history.notes')} wide>
          {notes.notes}
        </Fact>
      ) : null}
      {notes.advice ? (
        <Fact label={t('doctor.consult.history.advice')} wide>
          {notes.advice}
        </Fact>
      ) : null}
    </>
  );
}
