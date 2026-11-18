// §11.5 Patient page logic (pure): which status card to show, the timeline, and
// when to fire the CALLED alert. Copy lives in en.json / hi.json under `patient.*`.
import type { PublicPlace, PublicVisitCard } from '@/api/types';
import { formatClock, istDateKey } from './format';
import type { VisitStatus } from './domain';
import type { WaitEstimate } from './slip';

export type Lang = 'en' | 'hi';

/** A room or test location in the page language. */
export function placeName(p: PublicPlace | null, lang: Lang): string | null {
  if (!p) return null;
  return lang === 'hi' ? p.nameHi : p.name;
}

export type CardKind =
  | 'WAITING'
  | 'CALLED'
  | 'IN_CONSULT'
  | 'MISSED'
  | 'TESTS_PENDING'
  | 'REPORTS_READY'
  | 'DONE_TREATED'
  | 'DONE_REFERRED'
  | 'DONE_EMERGENCY'
  | 'DONE_NO_SHOW'
  | 'DONE_EXPIRED'
  | 'DONE_DAY_END';

/** The status card for a visit: one per status, and one per outcome once COMPLETED. */
export function cardKind(card: Pick<PublicVisitCard, 'status' | 'outcome'>): CardKind {
  if (card.status !== 'COMPLETED') return card.status;
  switch (card.outcome) {
    case 'REFERRED':
      return 'DONE_REFERRED';
    case 'EMERGENCY':
      return 'DONE_EMERGENCY';
    case 'NO_SHOW':
      return 'DONE_NO_SHOW';
    case 'EXPIRED':
      return 'DONE_EXPIRED';
    case 'NOT_SEEN_DAY_END':
      return 'DONE_DAY_END';
    default:
      return 'DONE_TREATED';
  }
}

/** Statuses where the patient may still be called (the "Turn on alerts" button shows). */
export function canBeCalled(status: VisitStatus): boolean {
  return status === 'WAITING';
}

/**
 * The call the CALLED alert is for: the latest CALLED time in the timeline while the
 * status is CALLED, else null. A second call (CALLED → MISSED → rejoin → CALLED) has a
 * new time, so it alerts again even if the phone never saw the MISSED in between.
 */
export function calledAlertKey(card: Pick<PublicVisitCard, 'status' | 'timeline'>): string | null {
  if (card.status !== 'CALLED') return null;
  const last = card.timeline.filter((t) => t.event === 'CALLED').at(-1);
  return last?.at ?? 'CALLED';
}

/** Fire the beep + vibration for a call that hasn't alerted yet (also on the first load). */
export function shouldAlert(
  lastAlerted: string | null,
  card: Pick<PublicVisitCard, 'status' | 'timeline'>,
): boolean {
  const key = calledAlertKey(card);
  return key !== null && key !== lastAlerted;
}

export type EstimateText =
  | { key: 'slip.estimateNext' | 'slip.estimatePaused' }
  | { key: 'patient.minutes'; count: number }
  | { key: 'patient.minutesRange'; low: number; high: number };

/** Estimated wait as an i18n key + values (§7.7 range, "next" or "paused"). */
export function estimateText(e: WaitEstimate | null): EstimateText {
  if (!e || e.kind === 'PAUSED') return { key: 'slip.estimatePaused' };
  if (e.kind === 'NEXT') return { key: 'slip.estimateNext' };
  const low = Math.max(0, Math.round(Math.min(e.min, e.max)));
  const high = Math.max(0, Math.round(Math.max(e.min, e.max)));
  return low === high
    ? { key: 'patient.minutes', count: low }
    : { key: 'patient.minutesRange', low, high };
}

// ---- Timeline: Registered → Waiting → Called → Consult → Tests → Reports ready → Review → Done

export const TIMELINE_STEPS = [
  'REGISTERED',
  'WAITING',
  'CALLED',
  'CONSULT',
  'TESTS',
  'REPORTS_READY',
  'REVIEW',
  'DONE',
] as const;
export type TimelineStep = (typeof TIMELINE_STEPS)[number];

export type StepState = 'done' | 'current' | 'upcoming' | 'skipped';

export interface TimelineRow {
  step: TimelineStep;
  state: StepState;
  /** ISO time of the step when known. */
  at: string | null;
}

type Card = Pick<PublicVisitCard, 'status' | 'outcome' | 'lane' | 'timeline' | 'tests'>;

const idx = (s: TimelineStep) => TIMELINE_STEPS.indexOf(s);

/** The step the patient is at now (for a visit that isn't COMPLETED). */
function currentStep(card: Card): TimelineStep {
  const review = card.lane === 'REVIEW';
  switch (card.status) {
    case 'WAITING':
      return review ? 'REVIEW' : 'WAITING';
    case 'CALLED':
    case 'MISSED':
      return review ? 'REVIEW' : 'CALLED';
    case 'IN_CONSULT':
      return review ? 'REVIEW' : 'CONSULT';
    case 'TESTS_PENDING':
      return 'TESTS';
    case 'REPORTS_READY':
      return 'REPORTS_READY';
    default:
      return 'DONE';
  }
}

/** Steps a COMPLETED visit actually went through. */
function reachedSteps(card: Card): Set<TimelineStep> {
  const has = (e: string) => card.timeline.some((t) => t.event === e);
  const review = card.lane === 'REVIEW';
  const reached = new Set<TimelineStep>(['REGISTERED', 'WAITING', 'DONE']);
  if (review || has('CALLED')) reached.add('CALLED');
  if (review || has('CONSULT_STARTED')) reached.add('CONSULT');
  if (review || has('TESTS_ORDERED') || card.tests.length > 0) reached.add('TESTS');
  const testsFinished = card.tests.length > 0 && card.tests.every((t) => t.status !== 'ORDERED');
  if (review || testsFinished) reached.add('REPORTS_READY');
  if (review && has('CONSULT_STARTED')) reached.add('REVIEW');
  return reached;
}

/**
 * §11.5 timeline: completed steps ticked with their times, the current step marked,
 * and steps a finished visit never needed shown as skipped. Times: a REVIEW-lane visit
 * keeps only its review-stage times (T12 starts a new waiting episode, §16).
 */
export function buildTimeline(card: Card): TimelineRow[] {
  const review = card.lane === 'REVIEW';
  const first = (e: string) => card.timeline.find((t) => t.event === e)?.at ?? null;
  const last = (e: string) => card.timeline.filter((t) => t.event === e).at(-1)?.at ?? null;
  const testsDone =
    card.tests.length > 0 && card.tests.every((t) => t.status !== 'ORDERED')
      ? last('TEST_DONE')
      : null;

  const times: Record<TimelineStep, string | null> = {
    REGISTERED: review ? null : first('REGISTERED'),
    WAITING: null,
    CALLED: review ? null : first('CALLED'),
    CONSULT: review ? null : first('CONSULT_STARTED'),
    TESTS: first('TESTS_ORDERED'),
    REPORTS_READY: testsDone,
    REVIEW: review ? first('CHECKED_IN') : null,
    DONE: first('COMPLETED'),
  };

  if (card.status === 'COMPLETED') {
    const reached = reachedSteps(card);
    return TIMELINE_STEPS.map((step) => ({
      step,
      state: reached.has(step) ? 'done' : 'skipped',
      at: reached.has(step) ? times[step] : null,
    }));
  }

  const cur = idx(currentStep(card));
  return TIMELINE_STEPS.map((step, i) => {
    const state: StepState = i < cur ? 'done' : i === cur ? 'current' : 'upcoming';
    return { step, state, at: state === 'upcoming' ? null : times[step] };
  });
}

const stepDate = {
  en: new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  }),
  hi: new Intl.DateTimeFormat('hi-IN', { day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }),
};

/**
 * A timeline step's time: "10:42" today; with the date first on another day (IST),
 * "17 Nov, 10:42" / "17 नवंबर, 10:42" (a review visit's earlier steps, a day-old link).
 */
export function formatStepTime(at: string, now: Date, lang: Lang): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '–';
  if (istDateKey(d) === istDateKey(now)) return formatClock(d);
  return `${stepDate[lang].format(d)}, ${formatClock(d)}`;
}
