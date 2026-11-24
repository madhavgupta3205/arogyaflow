import { describe, expect, it } from 'vitest';
import { istDateTime } from '../../lib/date.js';
import { computeStats, type StatsAudit, type StatsVisit } from './compute.js';

const TODAY = '2026-11-16';
const at = (hhmm: string, date = TODAY) => istDateTime(date, hhmm);
const dayStart = at('00:00');
const now = at('12:00');
const opts = { maxWaitMinutes: 90, today: TODAY, dayStart, now };

let n = 0;
function visit(o: Partial<StatsVisit> = {}): StatsVisit {
  n += 1;
  return {
    id: `v${n}`,
    deptCode: 'M',
    lane: 'NEW',
    band: 'ROUTINE',
    status: 'WAITING',
    date: TODAY,
    arrivalAt: at('10:00'),
    confidence: 'HIGH',
    llmStatus: 'OK',
    consults: [],
    ...o,
  };
}
const consult = (lane: 'NEW' | 'REVIEW', start: Date, end: Date) => ({
  lane,
  startAt: start,
  endAt: end,
});
function call(
  v: StatsVisit,
  when: string,
  waitMinutes: number,
  o: Partial<StatsAudit> = {},
): StatsAudit {
  return {
    action: 'CALL_NEXT',
    actorRole: 'DOCTOR',
    visitId: v.id,
    at: at(when),
    details: { lane: v.lane, band: v.band, waitMinutes },
    ...o,
  };
}
const audit = (
  action: string,
  v: StatsVisit | null,
  role: StatsAudit['actorRole'] = 'STAFF',
  when = '11:00',
): StatsAudit => ({
  action,
  actorRole: role,
  visitId: v?.id ?? null,
  at: at(when),
  details: {},
});

describe('computeStats (§20.2)', () => {
  it('empty day → zeros and nulls, never NaN', () => {
    const s = computeStats({ visits: [], audits: [] }, opts);
    expect(s.counts).toEqual({
      registered: 0,
      seen: 0,
      waiting: 0,
      referred: 0,
      emergency: 0,
      noShows: 0,
    });
    expect(s.waits.URGENT).toEqual({ called: 0, avgMinutes: null, maxMinutes: null });
    expect(s.triage.confidencePct).toEqual({ HIGH: null, MEDIUM: null, LOW: null });
    expect(s.triage.fallbackPct).toBeNull();
    expect(s.consult.NEW).toEqual({ count: 0, avgMinutes: null });
    expect(s.capped).toBe(0);
  });

  it('registered = visits dated today, referral copies left out, emergency redirects in', () => {
    const a = visit();
    const em = visit({ status: 'COMPLETED', outcome: 'EMERGENCY' });
    const ref = visit({ referredFromVisitId: a.id });
    const old = visit({ date: '2026-11-15', lane: 'REVIEW', status: 'WAITING' });
    const s = computeStats({ visits: [a, em, ref, old], audits: [] }, opts);
    expect(s.counts.registered).toBe(2);
    expect(s.counts.waiting).toBe(3); // a, ref and the review checked in today
  });

  it('seen = calls − not here − still CALLED (roster rule)', () => {
    const a = visit({ status: 'COMPLETED' });
    const b = visit({ status: 'MISSED' });
    const c = visit({ status: 'CALLED' });
    const audits = [
      call(a, '10:10', 10),
      call(b, '10:20', 20),
      audit('NOT_HERE', b, 'DOCTOR'),
      call(c, '10:30', 30),
    ];
    expect(computeStats({ visits: [a, b, c], audits }, opts).counts.seen).toBe(1);
  });

  it('referred / emergency come from today’s audit; no-shows from NO_SHOW missed today', () => {
    const a = visit({ status: 'COMPLETED', outcome: 'REFERRED' });
    const em = visit({ status: 'COMPLETED', outcome: 'EMERGENCY' });
    const ns = visit({ status: 'COMPLETED', outcome: 'NO_SHOW', missedAt: at('10:40') });
    const nsOld = visit({
      status: 'COMPLETED',
      outcome: 'NO_SHOW',
      missedAt: at('15:00', '2026-11-15'),
      date: '2026-11-15',
    });
    const audits = [
      audit('REFERRAL', a, 'DOCTOR'),
      audit('REDIRECT_EMERGENCY', em),
      audit('REFERRAL', null, 'DOCTOR', '11:00'),
    ];
    const s = computeStats({ visits: [a, em, ns, nsOld], audits }, opts);
    expect(s.counts).toMatchObject({ referred: 1, emergency: 1, noShows: 1 });
  });

  it('waits per band from the first call per (visit, lane); Review lane on its own', () => {
    const u = visit({ band: 'URGENT', status: 'COMPLETED' });
    const r1 = visit({ band: 'ROUTINE', status: 'COMPLETED' });
    const r2 = visit({ band: 'ROUTINE', status: 'COMPLETED' });
    const rev = visit({ band: 'ROUTINE', lane: 'REVIEW', status: 'COMPLETED' });
    const audits = [
      call(u, '10:05', 5),
      call(r1, '10:20', 20),
      // rejoined: the second call doesn't replace the first wait
      call(r1, '11:00', 60),
      call(r2, '10:40', 41),
      // the same visit: NEW wait 30 and later its review wait 4
      call(rev, '10:30', 30, { details: { lane: 'NEW', band: 'PRIORITY', waitMinutes: 30 } }),
      call(rev, '11:30', 4, { details: { lane: 'REVIEW', band: 'PRIORITY', waitMinutes: 4 } }),
    ];
    const s = computeStats({ visits: [u, r1, r2, rev], audits }, opts);
    expect(s.waits.URGENT).toEqual({ called: 1, avgMinutes: 5, maxMinutes: 5 });
    expect(s.waits.ROUTINE).toEqual({ called: 2, avgMinutes: 30.5, maxMinutes: 41 });
    expect(s.waits.PRIORITY).toEqual({ called: 1, avgMinutes: 30, maxMinutes: 30 });
    expect(s.waits.REVIEW).toEqual({ called: 1, avgMinutes: 4, maxMinutes: 4 });
  });

  it('the band at the call counts, not a later change', () => {
    const v = visit({ band: 'URGENT', status: 'COMPLETED' });
    const s = computeStats(
      {
        visits: [v],
        audits: [
          call(v, '10:10', 10, { details: { lane: 'NEW', band: 'ROUTINE', waitMinutes: 10 } }),
        ],
      },
      opts,
    );
    expect(s.waits.ROUTINE.called).toBe(1);
    expect(s.waits.URGENT.called).toBe(0);
  });

  it('capped: first wait ≥ maxWaitMinutes, or still waiting that long (boundary included)', () => {
    const at90 = visit({ status: 'COMPLETED' });
    const at89 = visit({ status: 'COMPLETED' });
    const waiting = visit({ arrivalAt: at('10:30') }); // 90 min at 12:00
    const waitingShort = visit({ arrivalAt: at('10:31') });
    const review = visit({ lane: 'REVIEW', arrivalAt: at('09:00') });
    const audits = [call(at90, '11:00', 90), call(at89, '11:00', 89.9)];
    expect(
      computeStats({ visits: [at90, at89, waiting, waitingShort, review], audits }, opts).capped,
    ).toBe(2);
  });

  it('band changes split by role; specific calls counted', () => {
    const v = visit();
    const audits = [
      audit('BAND_CHANGED', v, 'STAFF'),
      audit('BAND_CHANGED', v, 'STAFF'),
      audit('BAND_CHANGED', v, 'DOCTOR'),
      call(v, '10:10', 10, { action: 'CALL_SPECIFIC' }),
    ];
    const s = computeStats({ visits: [v], audits }, opts);
    expect(s.bandChanges).toEqual({ staff: 2, doctors: 1 });
    expect(s.specificCalls).toBe(1);
  });

  it('triage mix over registered visits; fallback = FAILED ÷ (OK + FAILED)', () => {
    const visits = [
      visit({ confidence: 'HIGH', llmStatus: 'OK' }),
      visit({ confidence: 'HIGH', llmStatus: 'OK' }),
      visit({ confidence: 'MEDIUM', llmStatus: 'FAILED' }),
      visit({ confidence: 'LOW', llmStatus: 'SKIPPED' }),
    ];
    const s = computeStats({ visits, audits: [] }, opts);
    expect(s.triage.confidence).toEqual({ HIGH: 2, MEDIUM: 1, LOW: 1 });
    expect(s.triage.confidencePct).toEqual({ HIGH: 50, MEDIUM: 25, LOW: 25 });
    expect(s.triage.llm).toEqual({ ok: 2, failed: 1, skipped: 1 });
    expect(s.triage.fallbackPct).toBe(33.3);
  });

  it('consult time by lane for consults ended today', () => {
    const visits = [
      visit({ status: 'COMPLETED', consults: [consult('NEW', at('10:00'), at('10:04'))] }),
      visit({ status: 'COMPLETED', consults: [consult('NEW', at('10:10'), at('10:16'))] }),
      visit({
        status: 'COMPLETED',
        lane: 'REVIEW',
        consults: [consult('REVIEW', at('11:00'), at('11:02'))],
      }),
      visit({ status: 'IN_CONSULT' }), // no entry until the consult ends
      visit({
        status: 'COMPLETED',
        consults: [consult('NEW', at('15:00', '2026-11-15'), at('15:09', '2026-11-15'))],
      }),
    ];
    const s = computeStats({ visits, audits: [] }, opts);
    expect(s.consult.NEW).toEqual({ count: 2, avgMinutes: 5 });
    expect(s.consult.REVIEW).toEqual({ count: 1, avgMinutes: 2 });
  });

  it('a New consult ended today still counts after the visit moved to the Review lane', () => {
    const reviewed = visit({
      lane: 'REVIEW',
      status: 'WAITING',
      consults: [consult('NEW', at('09:00'), at('09:06'))],
    });
    const twice = visit({
      lane: 'REVIEW',
      status: 'COMPLETED',
      consults: [
        consult('NEW', at('09:10'), at('09:14')),
        consult('REVIEW', at('11:00'), at('11:03')),
      ],
    });
    const s = computeStats({ visits: [reviewed, twice], audits: [] }, opts);
    expect(s.consult.NEW).toEqual({ count: 2, avgMinutes: 5 });
    expect(s.consult.REVIEW).toEqual({ count: 1, avgMinutes: 3 });
  });

  it('dept filter: only that dept’s visits and audit entries; yesterday’s audit ignored', () => {
    const m = visit({ deptCode: 'M', status: 'COMPLETED' });
    const o = visit({ deptCode: 'O', status: 'COMPLETED' });
    const audits = [
      call(m, '10:10', 10),
      call(o, '10:20', 20),
      { ...call(o, '10:20', 99), at: at('10:00', '2026-11-15') },
    ];
    const s = computeStats({ visits: [m, o], audits }, { ...opts, dept: 'O' });
    expect(s.counts.registered).toBe(1);
    expect(s.waits.ROUTINE).toEqual({ called: 1, avgMinutes: 20, maxMinutes: 20 });
  });
});
