import * as React from 'react';
import {
  BAND_LABELS,
  LANE_LABELS,
  statusMeta,
  type Band,
  type Confidence,
  type Lane,
  type RowTag,
  type StatusFor,
  type StatusKind,
  type StatusTone,
} from '@/lib/domain';
import { cn } from '@/lib/utils';
import en from '@/i18n/en.json';

// arogya-ui §4: band and lane chips are small, rounded-md, 11 px uppercase
// semibold, letter-spaced. Colour is never the only signal: every chip has text.

const chipBase =
  'inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-2xs font-semibold tracking-chip whitespace-nowrap uppercase';

const BAND_CLASS: Record<Band, string> = {
  URGENT: 'bg-band-urgent-bg text-band-urgent-fg',
  PRIORITY: 'bg-band-priority-bg text-band-priority-fg',
  ROUTINE: 'bg-band-routine-bg text-band-routine-fg',
};

export function BandChip({
  band,
  className,
  ...props
}: { band: Band } & React.ComponentProps<'span'>) {
  return (
    <span data-band={band} className={cn(chipBase, BAND_CLASS[band], className)} {...props}>
      {BAND_LABELS[band]}
    </span>
  );
}

const LANE_CLASS: Record<Lane, string> = {
  NEW: 'border border-lane-new-border bg-lane-new-bg text-lane-new-fg',
  REVIEW: 'bg-lane-review-bg text-lane-review-fg',
};

export function LaneChip({
  lane,
  className,
  ...props
}: { lane: Lane } & React.ComponentProps<'span'>) {
  return (
    <span data-lane={lane} className={cn(chipBase, LANE_CLASS[lane], className)} {...props}>
      {LANE_LABELS[lane]}
    </span>
  );
}

// Status chips are deliberately a different shape from band/lane chips:
// sentence case, 1 px border, a small coloured square before the label.
const TONE_CLASS: Record<StatusTone, { chip: string; dot: string }> = {
  neutral: {
    chip: 'border-status-neutral-border bg-status-neutral-bg text-status-neutral-fg',
    dot: 'bg-status-neutral-dot',
  },
  attention: {
    chip: 'border-status-attention-border bg-status-attention-bg text-status-attention-fg',
    dot: 'bg-status-attention-dot',
  },
  active: {
    chip: 'border-status-active-border bg-status-active-bg text-status-active-fg',
    dot: 'bg-status-active-dot',
  },
  danger: {
    chip: 'border-status-danger-border bg-status-danger-bg text-status-danger-fg',
    dot: 'bg-status-danger-dot',
  },
  pending: {
    chip: 'border-status-pending-border bg-status-pending-bg text-status-pending-fg',
    dot: 'bg-status-pending-dot',
  },
  ready: {
    chip: 'border-status-ready-border bg-status-ready-bg text-status-ready-fg',
    dot: 'bg-status-ready-dot',
  },
  done: {
    chip: 'border-status-done-border bg-status-done-bg text-status-done-fg',
    dot: 'bg-status-done-dot',
  },
  muted: {
    chip: 'border-status-muted-border bg-status-muted-bg text-status-muted-fg',
    dot: 'bg-status-muted-dot',
  },
};

type StatusChipProps<K extends StatusKind> = {
  kind: K;
  status: StatusFor<K>;
  /** Overrides the English label (the patient page shows Hindi labels). */
  label?: string;
} & React.ComponentProps<'span'>;

export function StatusChip<K extends StatusKind>({
  kind,
  status,
  label,
  className,
  ...props
}: StatusChipProps<K>) {
  const meta = statusMeta(kind, status);
  const tone = TONE_CLASS[meta?.tone ?? 'neutral'];
  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1.5 rounded-md border px-1.5 text-xs font-semibold whitespace-nowrap',
        tone.chip,
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className={cn('size-1.5 rounded-[1px]', tone.dot)} />
      {label ?? meta?.label ?? status}
    </span>
  );
}

// arogya-ui §4: AI output gets a small neutral tag in slate. No sparkles, no brand colour.
const AI_LABELS = en.ai;

export function AiTag({
  variant = 'suggestion',
  className,
  ...props
}: { variant?: keyof typeof AI_LABELS } & React.ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-md border border-border bg-muted px-1.5 text-2xs font-semibold whitespace-nowrap text-muted-foreground',
        className,
      )}
      {...props}
    >
      {AI_LABELS[variant]}
    </span>
  );
}

// Prompt 5b. Row tags (§11.2b: Follow-up / Referral / Rejoined / Capped / Nurse check).
// Status-chip shape (sentence case, 1 px border) so they read as facts, not bands.
// Nurse check uses the warning tone (arogya-ui §2 "Warning / nurse check").
const TAG_TONE: Record<RowTag, StatusTone> = {
  FOLLOW_UP: 'neutral',
  REFERRAL: 'ready',
  REJOINED: 'neutral',
  CAPPED: 'neutral',
  NURSE_CHECK: 'attention',
};

export function TagChip({
  tag,
  className,
  ...props
}: { tag: RowTag } & React.ComponentProps<'span'>) {
  const tone = TONE_CLASS[TAG_TONE[tag]];
  return (
    <span
      data-tag={tag}
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-md border px-1.5 text-xs font-semibold whitespace-nowrap',
        tone.chip,
        className,
      )}
      {...props}
    >
      {en.domain.tag[tag]}
    </span>
  );
}

// §8.8 confidence: neutral slate like the AI tag; Low uses the warning tone because it
// sends the patient for a nurse check (E11).
export function ConfidenceBadge({
  confidence,
  className,
  ...props
}: { confidence: Confidence } & React.ComponentProps<'span'>) {
  return (
    <span
      data-confidence={confidence}
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-md border px-1.5 text-xs font-semibold whitespace-nowrap',
        confidence === 'LOW'
          ? 'border-status-attention-border bg-warning-bg text-warning-fg'
          : 'border-border bg-surface text-muted-foreground',
        className,
      )}
      {...props}
    >
      {en.domain.confidence[confidence]}
    </span>
  );
}

// Prompt 6, §11.3 "reserved-to-me first, marked Yours": a review reserved to this doctor
// (§7.3). Status-chip shape in the review-lane (sky) tone, with a text label.
export function YoursChip({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-testid="yours-chip"
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-md border px-1.5 text-xs font-semibold whitespace-nowrap',
        TONE_CLASS.active.chip,
        className,
      )}
      {...props}
    >
      {en.doctor.queue.yours}
    </span>
  );
}
