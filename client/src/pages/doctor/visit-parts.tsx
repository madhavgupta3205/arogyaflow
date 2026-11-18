import * as React from 'react';
import type { Patient, Visit } from '@/api/types';
import { AiTag, BandChip, ConfidenceBadge, LaneChip, TagChip } from '@/components/chips';
import { useStaffT } from '@/i18n/use-staff-t';
import { maskPhone, triageBandNote, visitToken } from '@/lib/doctor';
import { rowTags } from '@/lib/queue';
import { cn } from '@/lib/utils';

// Pieces shared by the consult and review screens (§11.3).

/** §11.3 patient header: name, age, gender, phone (masked, last 4), tags. */
export function PatientHeader({ visit, patient }: { visit: Visit; patient: Patient | null }) {
  const t = useStaffT();
  const tags = rowTags(visit);
  return (
    <header className="border-b border-border px-6 py-4" data-testid="patient-header">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-title font-semibold">{visitToken(visit)}</span>
        <h2 className="min-w-0 text-title font-semibold break-words">
          {patient?.name ?? t('common.dash')}
        </h2>
        <LaneChip lane={visit.lane} />
        <BandChip band={visit.band} />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-muted-foreground">
        {patient ? (
          <>
            <span>
              {t('doctor.consult.ageGender', {
                age: patient.age,
                gender: t(`domain.gender.${patient.gender}`),
              })}
            </span>
            <span className="font-mono tabular-nums" data-testid="masked-phone">
              {t('doctor.consult.phone', { phone: maskPhone(patient.phone) })}
            </span>
          </>
        ) : null}
        {tags.length ? (
          <span className="flex flex-wrap gap-1">
            {tags.map((tag) => (
              <TagChip key={tag} tag={tag} />
            ))}
          </span>
        ) : null}
      </div>
    </header>
  );
}

/** A heading + body region inside a screen (1 px border, 8 px radius, no shadow). */
export function Region({
  title,
  meta,
  children,
  className,
  testId,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section
      className={cn('rounded-lg border border-border bg-surface', className)}
      data-testid={testId}
    >
      <h3 className="flex items-center gap-2 border-b border-border px-4 py-2 text-base font-semibold">
        {title}
        {meta ? <span className="ml-auto flex items-center gap-2">{meta}</span> : null}
      </h3>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

/** A label/value grid (label 12 px muted above value). */
export function Facts({ children, className }: { children: React.ReactNode; className?: string }) {
  return <dl className={cn('grid grid-cols-2 gap-x-6 gap-y-3', className)}>{children}</dl>;
}

export function Fact({
  label,
  children,
  wide,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={cn('min-w-0', wide && 'col-span-2')}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-base break-words whitespace-pre-line">{children}</dd>
    </div>
  );
}

/** §11.3 triage card: final band, reasons, confidence, LLM summary, symptoms, duration,
 *  severity, and whether staff changed the band. */
export function TriageCard({ visit }: { visit: Visit }) {
  const t = useStaffT();
  const tr = visit.triage;
  const note = triageBandNote(tr, visit.band);
  const suggested = t('doctor.consult.triage.suggested', {
    band: t(`domain.band.${tr.suggestedBand}`),
  });
  return (
    <Region title={t('doctor.consult.triage.title')} testId="triage-card">
      <Facts>
        <Fact label={t('doctor.consult.triage.finalBand')}>
          <span className="flex flex-wrap items-center gap-2">
            <BandChip band={visit.band} />
            <span className="text-table text-muted-foreground" data-testid="band-note">
              {note.kind === 'changedByStaff'
                ? `${t('doctor.consult.triage.changedByStaff')} · ${suggested}`
                : note.kind === 'changed'
                  ? `${t('doctor.consult.triage.bandNow', { band: t(`domain.band.${visit.band}`) })} · ${suggested}`
                  : t('doctor.consult.triage.asSuggested')}
            </span>
          </span>
          {note.kind === 'changedByStaff' && note.reason ? (
            <span className="mt-0.5 block text-table text-muted-foreground">
              {t('doctor.consult.triage.changeReason', { reason: note.reason })}
            </span>
          ) : null}
        </Fact>
        <Fact label={t('doctor.consult.triage.confidence')}>
          <ConfidenceBadge confidence={tr.confidence} />
        </Fact>
        <Fact label={t('doctor.consult.triage.reasons')} wide>
          {tr.reasons.length ? (
            <ul className="list-disc pl-5">
              {tr.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : (
            <span className="text-muted-foreground">{t('doctor.consult.triage.noReasons')}</span>
          )}
        </Fact>
        {tr.redFlags.length ? (
          <Fact label={t('doctor.consult.triage.redFlags')} wide>
            {tr.redFlags.map((k) => t(`redFlag.keys.${k}`)).join(', ')}
          </Fact>
        ) : null}
        <Fact
          label={
            <span className="flex items-center gap-2">
              {t('doctor.consult.triage.summary')}
              {tr.summaryEn ? <AiTag variant="verify" /> : null}
            </span>
          }
          wide
        >
          {tr.summaryEn ? (
            tr.summaryEn
          ) : (
            <span className="text-muted-foreground">
              {tr.llmStatus === 'FAILED'
                ? t('doctor.consult.triage.aiFallback')
                : t('doctor.consult.triage.noSummary')}
            </span>
          )}
        </Fact>
        <Fact label={t('doctor.consult.triage.symptoms')} wide>
          {tr.symptoms.length
            ? tr.symptoms.map((k) => t(`chips.${k}`)).join(', ')
            : t('common.dash')}
        </Fact>
        {tr.freeText?.trim() ? (
          <Fact label={t('doctor.consult.triage.patientWords')} wide>
            {tr.freeText}
          </Fact>
        ) : null}
        <Fact label={t('doctor.consult.triage.duration')}>
          {t(`domain.duration.${tr.duration}`)}
        </Fact>
        <Fact label={t('doctor.consult.triage.severity')}>
          {t(`domain.severity.${tr.severity}`)}
        </Fact>
      </Facts>
    </Region>
  );
}

/** Bottom action bar of a screen: one primary on the left, the rest outline (arogya-ui §3). */
export function ActionBar({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-border bg-surface px-6 py-3"
      data-testid="action-bar"
    >
      {children}
    </div>
  );
}
