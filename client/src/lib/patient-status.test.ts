import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import hi from '@/i18n/hi.json';
import type { PublicVisitCard } from '@/api/types';
import { PATIENT_FIXTURES, patientFixture } from '@/pages/dev/public-fixtures';
import { VISIT_OUTCOMES, VISIT_STATUSES } from './domain';
import {
  buildTimeline,
  canBeCalled,
  calledAlertKey,
  cardKind,
  estimateText,
  formatStepTime,
  shouldAlert,
  TIMELINE_STEPS,
} from './patient-status';

const now = new Date('2026-11-18T05:00:00Z');

describe('cardKind (§11.5 one card per status / outcome)', () => {
  it('every non-final status is its own card', () => {
    for (const s of VISIT_STATUSES.filter((x) => x !== 'COMPLETED')) {
      expect(cardKind({ status: s, outcome: null })).toBe(s);
    }
  });
  it('COMPLETED splits by outcome', () => {
    const kinds = VISIT_OUTCOMES.map((o) => cardKind({ status: 'COMPLETED', outcome: o }));
    expect(kinds).toEqual([
      'DONE_TREATED',
      'DONE_REFERRED',
      'DONE_EMERGENCY',
      'DONE_NO_SHOW',
      'DONE_EXPIRED',
      'DONE_DAY_END',
    ]);
  });
  it('every outcome has copy in English and Hindi', () => {
    for (const o of VISIT_OUTCOMES) {
      expect(en.patient.done[o]).toBeTruthy();
      expect(hi.patient.done[o]).toBeTruthy();
    }
  });
});

describe('alerts', () => {
  type AlertCard = Pick<PublicVisitCard, 'status' | 'timeline'>;
  const reg = { event: 'REGISTERED' as const, at: '2026-11-18T04:00:00.000Z' };
  const call1 = { event: 'CALLED' as const, at: '2026-11-18T04:30:00.000Z' };
  const missed = { event: 'MISSED' as const, at: '2026-11-18T04:35:00.000Z' };
  const call2 = { event: 'CALLED' as const, at: '2026-11-18T04:50:00.000Z' };
  const waiting: AlertCard = { status: 'WAITING', timeline: [reg] };
  const called1: AlertCard = { status: 'CALLED', timeline: [reg, call1] };
  const called2: AlertCard = { status: 'CALLED', timeline: [reg, call1, missed, call2] };

  it('fires for a call not yet alerted (also on first load while CALLED), once', () => {
    expect(shouldAlert(null, waiting)).toBe(false);
    expect(shouldAlert(null, called1)).toBe(true);
    expect(calledAlertKey(called1)).toBe(call1.at);
    expect(shouldAlert(calledAlertKey(called1), called1)).toBe(false); // refetch, same call
    expect(shouldAlert(calledAlertKey(called1), { ...called1, status: 'IN_CONSULT' })).toBe(false);
  });

  it('CALLED → MISSED → rejoin → CALLED while offline: the phone only sees CALLED twice, and alerts again', () => {
    const last = calledAlertKey(called1);
    expect(shouldAlert(last, called2)).toBe(true);
    expect(calledAlertKey(called2)).toBe(call2.at);
  });

  it('CALLED with no time in the timeline still alerts once', () => {
    const bare: AlertCard = { status: 'CALLED', timeline: [reg] };
    expect(shouldAlert(null, bare)).toBe(true);
    expect(shouldAlert(calledAlertKey(bare), bare)).toBe(false);
  });
  it('the Turn on alerts button shows only while the patient can be called', () => {
    expect(VISIT_STATUSES.filter(canBeCalled)).toEqual(['WAITING']);
  });
});

describe('estimateText', () => {
  it('range, single value, next, paused', () => {
    expect(estimateText({ kind: 'RANGE', estimate: 30, min: 25, max: 40 })).toEqual({
      key: 'patient.minutesRange',
      low: 25,
      high: 40,
    });
    expect(estimateText({ kind: 'RANGE', estimate: 5, min: 5, max: 5 })).toEqual({
      key: 'patient.minutes',
      count: 5,
    });
    expect(estimateText({ kind: 'NEXT' })).toEqual({ key: 'slip.estimateNext' });
    expect(estimateText({ kind: 'PAUSED' })).toEqual({ key: 'slip.estimatePaused' });
    expect(estimateText(null)).toEqual({ key: 'slip.estimatePaused' });
  });
});

describe('buildTimeline (§11.5)', () => {
  const states = (c: PublicVisitCard) =>
    Object.fromEntries(buildTimeline(c).map((r) => [r.step, r.state]));
  const fx = (n: Parameters<typeof patientFixture>[0]) => patientFixture(n, now);

  it('always the 8 steps in PRD order', () => {
    for (const n of PATIENT_FIXTURES) {
      expect(buildTimeline(fx(n)).map((r) => r.step)).toEqual([...TIMELINE_STEPS]);
    }
  });

  it('WAITING (new): Registered done with its time, Waiting current, rest next', () => {
    const rows = buildTimeline(fx('waiting'));
    expect(rows[0]).toMatchObject({ step: 'REGISTERED', state: 'done' });
    expect(rows[0]!.at).toBeTruthy();
    expect(rows[1]).toMatchObject({ step: 'WAITING', state: 'current' });
    expect(rows.slice(2).every((r) => r.state === 'upcoming' && r.at === null)).toBe(true);
  });

  it('CALLED / IN_CONSULT / MISSED / TESTS_PENDING / REPORTS_READY move the current step', () => {
    expect(states(fx('called')).CALLED).toBe('current');
    expect(states(fx('missed')).CALLED).toBe('current');
    expect(states(fx('in-consult')).CONSULT).toBe('current');
    expect(states(fx('tests-pending'))).toMatchObject({ CONSULT: 'done', TESTS: 'current' });
    expect(states(fx('reports-ready'))).toMatchObject({
      TESTS: 'done',
      REPORTS_READY: 'current',
      REVIEW: 'upcoming',
    });
  });

  it('reports-ready time = the last test result once none are pending', () => {
    const c = fx('reports-ready');
    const ready = buildTimeline(c).find((r) => r.step === 'REPORTS_READY')!;
    expect(ready.at).toBe(c.timeline.filter((t) => t.event === 'TEST_DONE').at(-1)!.at);
    const pending = buildTimeline(fx('tests-pending')).find((r) => r.step === 'REPORTS_READY')!;
    expect(pending.at).toBeNull();
  });

  it('REVIEW lane waiting: everything before Review done, Review current at check-in', () => {
    const c = fx('review-waiting');
    const rows = buildTimeline(c);
    expect(states(c)).toMatchObject({
      REGISTERED: 'done',
      CALLED: 'done',
      CONSULT: 'done',
      TESTS: 'done',
      REPORTS_READY: 'done',
      REVIEW: 'current',
      DONE: 'upcoming',
    });
    const review = rows.find((r) => r.step === 'REVIEW')!;
    expect(review.at).toBe(c.timeline.find((t) => t.event === 'CHECKED_IN')!.at);
  });

  it('COMPLETED: steps never needed are skipped, Done ticked with its time', () => {
    expect(states(fx('done-treated'))).toMatchObject({
      CONSULT: 'done',
      TESTS: 'skipped',
      REPORTS_READY: 'skipped',
      REVIEW: 'skipped',
      DONE: 'done',
    });
    expect(buildTimeline(fx('done-treated')).at(-1)!.at).toBeTruthy();
    expect(states(fx('done-day-end'))).toMatchObject({
      WAITING: 'done',
      CALLED: 'skipped',
      CONSULT: 'skipped',
      DONE: 'done',
    });
    expect(states(fx('done-no-show'))).toMatchObject({ CALLED: 'done', CONSULT: 'skipped' });
    expect(states(fx('done-expired'))).toMatchObject({
      TESTS: 'done',
      REPORTS_READY: 'done', // all results were in; the review never happened
      REVIEW: 'skipped',
    });
  });

  it('a reviewed visit counts the review', () => {
    const c: PublicVisitCard = {
      ...fx('review-waiting'),
      status: 'COMPLETED',
      outcome: 'TREATED',
      timeline: [
        { event: 'CHECKED_IN', at: '2026-11-18T04:00:00Z' },
        { event: 'CALLED', at: '2026-11-18T04:10:00Z' },
        { event: 'CONSULT_STARTED', at: '2026-11-18T04:12:00Z' },
        { event: 'COMPLETED', at: '2026-11-18T04:20:00Z' },
      ],
    };
    expect(buildTimeline(c).every((r) => r.state === 'done')).toBe(true);
  });
});

describe('public i18n (§14.1): every English key has a Hindi string', () => {
  function keys(o: unknown, prefix = ''): string[] {
    if (o === null || typeof o !== 'object') return [prefix];
    return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
      keys(v, prefix ? `${prefix}.${k}` : k),
    );
  }
  it.each(['patient', 'tv', 'rules', 'slip'] as const)('%s', (section) => {
    const enKeys = keys(en[section]);
    const hiKeys = new Set(keys(hi[section]));
    // English-only slip lines (they are printed in English with a separate Hindi line).
    const englishOnly = new Set([
      'estimate',
      'token',
      'dept',
      'lane',
      'watchTv',
      'maxWait',
      'scan',
      'estimateRange',
    ]);
    const missing = enKeys.filter(
      (k) => !hiKeys.has(k) && !(section === 'slip' && englishOnly.has(k)),
    );
    expect(missing).toEqual([]);
  });
});

describe('formatStepTime (timeline: date first when not today)', () => {
  const today = new Date('2026-11-18T06:00:00Z'); // 11:30 IST
  it('today: time only (IST)', () => {
    expect(formatStepTime('2026-11-18T04:12:00Z', today, 'en')).toBe('09:42');
  });
  it('another day: date, then time, in the page language', () => {
    expect(formatStepTime('2026-11-15T04:12:00Z', today, 'en')).toBe('15 Nov, 09:42');
    expect(formatStepTime('2026-11-15T04:12:00Z', today, 'hi')).toBe('15 नवंबर, 09:42');
  });
  it('IST midnight decides the day, not UTC', () => {
    // 2026-11-17T19:00Z is 00:30 IST on the 18th: today.
    expect(formatStepTime('2026-11-17T19:00:00Z', today, 'en')).toBe('00:30');
    // 2026-11-17T18:00Z is 23:30 IST on the 17th.
    expect(formatStepTime('2026-11-17T18:00:00Z', today, 'en')).toBe('17 Nov, 23:30');
  });
});
