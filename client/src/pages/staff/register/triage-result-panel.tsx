import * as React from 'react';
import type { TriageResult } from '@/api/types';
import { BandSelector } from '@/components/band-selector';
import { AiTag, BandChip, ConfidenceBadge } from '@/components/chips';
import { Notice } from '@/components/page-state';
import { ReasonPicker } from '@/components/reason-picker';
import { RedFlagBanner } from '@/components/red-flag-banner';
import { Button } from '@/components/ui/button';
import { useStaffT } from '@/i18n/use-staff-t';
import type { Band } from '@/lib/domain';
import type { ReasonValue } from '@/lib/change-reason';

// §11.2a result card + §8.9 staff confirmation. The rules decide the suggestion; the
// AI part (summary) is tagged "AI suggestion" in slate (arogya-ui §4).
// §8.8: MEDIUM shows the amber "Check symptoms" hint with the symptoms found; LOW shows
// "Nurse please check" and preselects no band, so staff must choose one.

interface TriageResultPanelProps {
  result: TriageResult;
  stale: boolean;
  /** Why the result is stale (inputs edited, preview expired, no longer valid). */
  staleMessage: string;
  /** Red-flag patient kept in the OPD, with the reason (null = not yet decided). */
  keptReason: string | null;
  onKeep: (reason: string) => void;
  onUndoKeep: () => void;
  onEmergency: () => void;
  /** null = nothing chosen yet (LOW confidence). */
  finalBand: Band | null;
  onBand: (b: Band) => void;
  bandError: string | undefined;
  reason: ReasonValue;
  onReason: (v: ReasonValue) => void;
  reasonError: string | undefined;
  onConfirm: () => void;
  busy: boolean;
  confirmRef: React.RefObject<HTMLButtonElement | null>;
}

export function TriageResultPanel({
  result,
  stale,
  staleMessage,
  keptReason,
  onKeep,
  onUndoKeep,
  onEmergency,
  finalBand,
  onBand,
  bandError,
  reason,
  onReason,
  reasonError,
  onConfirm,
  busy,
  confirmRef,
}: TriageResultPanelProps) {
  const t = useStaffT();
  const hasRedFlag = result.redFlags.length > 0;
  const showConfirm = !hasRedFlag || keptReason !== null;
  const bandChanged = finalBand !== null && finalBand !== result.suggestedBand;
  const symptomNames = result.symptoms
    .filter((k) => k !== 'OTHER')
    .map((k) => t(`chips.${k}`))
    .join(', ');

  return (
    <section
      aria-labelledby="triage-result-h"
      data-testid="triage-result"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="triage-result-h" className="text-title font-semibold">
          {t('staff.register.result.heading')}
        </h2>
        <AiTag variant="verify" />
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {t('staff.register.result.time', { ms: Math.round(result.ms) })}
        </span>
      </div>

      {stale ? <Notice tone="warning">{staleMessage}</Notice> : null}

      {hasRedFlag && keptReason === null ? (
        <RedFlagBanner
          reasons={result.reasons}
          onEmergency={onEmergency}
          onKeepInOpd={onKeep}
          busy={busy || stale}
        />
      ) : null}

      {hasRedFlag && keptReason !== null ? (
        <Notice tone="warning" title={t('redFlag.keptTitle')}>
          <p className="break-words">{t('redFlag.keptReason', { reason: keptReason })}</p>
          <Button variant="link" size="sm" className="mt-1" onClick={onUndoKeep}>
            {t('redFlag.undoKeep')}
          </Button>
        </Notice>
      ) : null}

      <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-4 gap-y-3 rounded-lg border border-border bg-surface p-4">
        <dt className="text-table text-muted-foreground">{t('staff.register.result.suggested')}</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <BandChip band={result.suggestedBand} data-testid="suggested-band" />
          <ConfidenceBadge confidence={result.confidence} />
        </dd>

        <dt className="text-table text-muted-foreground">{t('staff.register.result.reasons')}</dt>
        <dd>
          {result.reasons.length > 0 ? (
            <ul className="list-disc space-y-0.5 pl-5 text-base break-words">
              {result.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : (
            <p className="text-base text-muted-foreground">
              {t('staff.register.result.noReasons')}
            </p>
          )}
        </dd>

        {result.summaryEn ? (
          <>
            <dt className="text-table text-muted-foreground">
              {t('staff.register.result.summary')}
            </dt>
            <dd className="flex flex-col items-start gap-1">
              <p className="text-base break-words">{result.summaryEn}</p>
              <AiTag />
            </dd>
          </>
        ) : null}
      </dl>

      {result.llmStatus === 'FAILED' ? (
        <Notice tone="info">{t('staff.register.result.fallback')}</Notice>
      ) : null}
      {result.confidence === 'MEDIUM' ? (
        <Notice
          tone="warning"
          title={t('staff.register.result.checkSymptoms')}
          data-testid="check-symptoms"
        >
          {symptomNames
            ? t('staff.register.result.checkSymptomsFound', { symptoms: symptomNames })
            : t('staff.register.result.checkSymptomsNone')}
        </Notice>
      ) : null}
      {result.confidence === 'LOW' ? (
        <Notice tone="warning" title={t('staff.register.result.nurseCheckTitle')}>
          {t('staff.register.result.nurseCheck')}
        </Notice>
      ) : null}

      {showConfirm ? (
        <div className="flex flex-col gap-4 border-t border-border pt-4">
          <div className="flex flex-col gap-1.5">
            <span id="final-band-label" className="text-base font-semibold">
              {t('staff.register.result.finalBand')}
            </span>
            <BandSelector
              label={t('staff.register.result.finalBand')}
              value={finalBand}
              onChange={onBand}
              suggested={result.suggestedBand}
              disabled={busy}
              invalid={bandError !== undefined}
              describedBy={bandError ? 'final-band-error' : undefined}
              className="max-w-[420px]"
            />
            {bandError ? (
              <p id="final-band-error" className="text-xs text-error-text">
                {bandError}
              </p>
            ) : null}
          </div>
          {bandChanged ? (
            <ReasonPicker
              label={t('staff.register.result.changeReason')}
              value={reason}
              onChange={onReason}
              error={reasonError}
              disabled={busy}
            />
          ) : null}
          <div>
            <Button ref={confirmRef} onClick={onConfirm} disabled={busy || stale}>
              {busy ? t('staff.register.result.confirming') : t('staff.register.result.confirm')}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
