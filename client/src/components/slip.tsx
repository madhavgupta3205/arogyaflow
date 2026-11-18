import { QrCode } from '@/components/qr-code';
import type { Slip as SlipData } from '@/api/types';
import { useHindiT, useStaffT } from '@/i18n/use-staff-t';
import type { Band } from '@/lib/domain';
import { formatDate, formatClock, formatRange } from '@/lib/format';
import { patientUrl, slipLaneLabel, type WaitEstimate } from '@/lib/slip';
import { cn } from '@/lib/utils';

// §12.3 printable slip, 80 mm thermal-receipt style, black on white only (arogya-ui §3).
// Contents: hospital name · date & time · token (very large) · department · lane label ·
// estimated wait · TV line · max-wait promise · QR to the patient link · Hindi line.
// The band and symptoms are NOT printed; no patient details (§13 F7).

interface SlipProps {
  slip: SlipData;
  /** The band the desk confirmed: only picks "Urgent care" vs "General" (§13 F1). */
  band: Band | null;
  origin: string;
  className?: string;
}

function estimateText(e: WaitEstimate | null, t: ReturnType<typeof useStaffT>): string {
  if (!e || e.kind === 'PAUSED') return t('slip.estimatePaused');
  if (e.kind === 'NEXT') return t('slip.estimateNext');
  return formatRange(e.min, e.max);
}

function estimateTextHi(e: WaitEstimate | null, hi: ReturnType<typeof useHindiT>): string {
  if (!e || e.kind === 'PAUSED') return hi('slip.estimatePaused');
  if (e.kind === 'NEXT') return hi('slip.estimateNext');
  const lo = Math.round(Math.min(e.min, e.max));
  const hiV = Math.round(Math.max(e.min, e.max));
  return lo === hiV
    ? hi('slip.minutes', { count: lo })
    : hi('slip.minutesRange', { low: lo, high: hiV });
}

export function Slip({ slip, band, origin, className }: SlipProps) {
  const t = useStaffT();
  const hi = useHindiT();
  const lane = slipLaneLabel(slip.lane, band);
  const url = patientUrl(origin, slip.patientPath);
  return (
    <article
      data-print-slip
      data-testid="slip"
      aria-label={t('staff.register.slipHeading', { token: slip.token })}
      className={cn(
        'w-[80mm] max-w-full bg-slip-bg px-4 py-4 font-sans text-[13px] leading-[18px] text-slip-fg',
        className,
      )}
    >
      <header className="text-center">
        <p className="font-semibold">{t('common.hospitalName')}</p>
        <p lang="hi" className="text-xs">
          {hi('common.hospitalName')}
        </p>
        <p className="mt-1 text-xs tabular-nums">
          {formatDate(slip.issuedAt)} · {formatClock(slip.issuedAt)}
        </p>
      </header>

      <div className="mt-3 border-y border-slip-fg py-2 text-center">
        <p className="text-xs uppercase">{t('slip.token')}</p>
        <p
          data-testid="slip-token"
          className="font-sans text-token leading-none font-semibold tabular-nums"
        >
          {slip.token}
        </p>
      </div>

      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt>{t('slip.dept')}</dt>
        <dd className="text-right font-semibold">{slip.deptName}</dd>
        <dt>{t('slip.lane')}</dt>
        <dd className="text-right font-semibold" data-testid="slip-lane">
          {t(`slip.laneLabel.${lane}`)}
        </dd>
        <dt>{t('slip.estimate')}</dt>
        <dd className="text-right font-semibold tabular-nums">{estimateText(slip.estimate, t)}</dd>
      </dl>

      <p className="mt-3">{t('slip.watchTv')}</p>
      <p className="mt-1 font-semibold">{t('slip.maxWait', { minutes: slip.maxWaitMinutes })}</p>

      <p lang="hi" className="mt-3 border-t border-dashed border-slip-fg pt-2 text-xs leading-5">
        {hi('slip.hindiLine', {
          token: slip.token,
          dept: slip.deptNameHi,
          lane: hi(`slip.laneLabel.${lane}`),
          estimate: estimateTextHi(slip.estimate, hi),
          minutes: slip.maxWaitMinutes,
        })}
      </p>

      <footer className="mt-3 flex flex-col items-center gap-1">
        <QrCode value={url} size={120} label={t('slip.scan')} />
        <p className="text-xs">{t('slip.scan')}</p>
        <p className="font-mono text-[10px] break-all">{url}</p>
      </footer>
    </article>
  );
}
