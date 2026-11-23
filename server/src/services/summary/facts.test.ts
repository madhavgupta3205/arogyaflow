// PRD §8A.5: counts, timeline, tests history, open items (and "not recorded"), by code.
import { describe, expect, it } from 'vitest';
import { buildSummaryInput } from './buildInput.js';
import { buildFacts } from './facts.js';
import { DOCTOR_B, NOW, SETTINGS, daysAgo, order, source, visit } from './testHelpers.js';
import type { SourceTest, SourceVisit, SummarySource } from './types.js';

function facts(others: SourceVisit[], tests: SourceTest[] = [], o: Partial<SummarySource> = {}) {
  const built = buildSummaryInput(source(others, tests, o), SETTINGS, NOW);
  return { built, facts: buildFacts(built) };
}

describe('counts', () => {
  it('visits, date range and per-dept counts (largest first, M/O/N on ties)', () => {
    const { facts: f } = facts([
      visit({ deptCode: 'N', arrivalAt: daysAgo(10) }),
      visit({ deptCode: 'M', arrivalAt: daysAgo(200) }),
      visit({ deptCode: 'N', arrivalAt: daysAgo(100) }),
      visit({ deptCode: 'O', arrivalAt: daysAgo(50) }),
    ]);
    expect(f.counts).toEqual({
      visits: 4,
      firstDate: '2026-04-30',
      lastDate: '2026-11-06',
      byDept: [
        { dept: 'N', count: 2 },
        { dept: 'M', count: 1 },
        { dept: 'O', count: 1 },
      ],
      omitted: 0,
    });
  });

  it('omitted counts visits older than the lookback too', () => {
    const f = facts([visit({ arrivalAt: daysAgo(5) }), visit({ arrivalAt: daysAgo(400) })]).facts;
    expect(f.counts).toMatchObject({ visits: 1, omitted: 1 });
  });

  it('omitted comes from the summaryMaxVisits limit', () => {
    const vs = Array.from({ length: 12 }, (_, i) => visit({ arrivalAt: daysAgo(i + 1) }));
    expect(facts(vs).facts.counts.omitted).toBe(2);
  });
});

describe('timeline', () => {
  it('newest first with date · dept · doctor · outcome and the chief complaint', () => {
    const a = visit({ arrivalAt: daysAgo(40), outcome: 'EXPIRED' });
    const b = visit({
      arrivalAt: daysAgo(4),
      deptCode: 'O',
      doctorId: DOCTOR_B,
      consult: { chiefComplaint: 'Knee pain' },
    });
    const t = facts([a, b]).facts.timeline;
    expect(t.map((e) => [e.ref, e.date, e.dept, e.doctor, e.outcome, e.chiefComplaint])).toEqual([
      ['V2', '2026-11-12', 'O', 'Dr. B', 'TREATED', 'Knee pain'],
      ['V1', '2026-10-07', 'M', 'Dr. A', 'EXPIRED', 'Fever'],
    ]);
    expect(t.map((e) => e.chain)).toEqual(['V2', 'V1']);
  });

  it('E34: a referral chain stays together as one group, even with a visit dated between', () => {
    const from = visit({ arrivalAt: daysAgo(100), outcome: 'REFERRED', deptCode: 'M' });
    const between = visit({ arrivalAt: daysAgo(60), deptCode: 'O' });
    const to = visit({ arrivalAt: daysAgo(30), deptCode: 'N', referredFromVisitId: from._id });
    from.referredToVisitId = to._id;
    const latest = visit({ arrivalAt: daysAgo(5) });
    const t = facts([from, between, to, latest]).facts.timeline;
    // refs: from V1, between V2, to V3, latest V4
    expect(t.map((e) => [e.ref, e.chain])).toEqual([
      ['V4', 'V4'],
      ['V3', 'V1'],
      ['V1', 'V1'],
      ['V2', 'V2'],
    ]);
    expect(t[1]!.referredFrom).toMatchObject({ ref: 'V1', dept: 'M' });
    expect(t[2]!.referredTo).toMatchObject({ ref: 'V3', dept: 'N', current: false });
  });

  it('E34: a referral to the visit being seen now is marked current', () => {
    const src = source([]);
    const from = visit({
      arrivalAt: daysAgo(0, '09:00'),
      outcome: 'REFERRED',
      referredToVisitId: src.current._id,
    });
    src.others.push(from);
    const f = buildFacts(buildSummaryInput(src, SETTINGS, NOW));
    expect(f.timeline[0]!.referredTo).toMatchObject({ ref: null, current: true, dept: 'N' });
    expect(f.openItems).toEqual([]); // being completed right now: not an open item
  });
});

describe('tests history', () => {
  it('test · date · status · result note, newest order first, with the ref and file count', () => {
    const v1 = visit({ arrivalAt: daysAgo(40) });
    const v2 = visit({ arrivalAt: daysAgo(4) });
    const t1 = order(v1, { testKey: 'CT', resultNote: 'Normal study' });
    const t2 = order(v2, {
      testKey: 'SUGAR',
      status: 'ORDERED',
      resultNote: null,
      completedAt: null,
      files: [],
    });
    const t3 = order(v1, {
      status: 'CANCELLED',
      cancelReason: 'Review expired',
      resultNote: null,
      completedAt: null,
      files: [],
    });
    const tests = facts([v1, v2], [t1, t2, t3]).facts.tests;
    expect(
      tests.map((t) => [t.ref, t.name, t.status, t.resultNote, t.cancelReason, t.fileCount]),
    ).toEqual([
      ['V2', 'Blood Sugar', 'ORDERED', undefined, undefined, 0],
      ['V1', 'CT Scan', 'COMPLETED', 'Normal study', undefined, 1],
      ['V1', 'Complete Blood Count', 'CANCELLED', undefined, 'Review expired', 0],
    ]);
  });
});

describe('open items', () => {
  it('a test still pending', () => {
    const v = visit({ status: 'TESTS_PENDING', outcome: null, arrivalAt: daysAgo(3) });
    const t = order(v, {
      testKey: 'SUGAR',
      status: 'ORDERED',
      resultNote: null,
      completedAt: null,
    });
    expect(facts([v], [t]).facts.openItems).toEqual([
      {
        kind: 'TEST_PENDING',
        ref: 'V1',
        visitId: v._id.toString(),
        date: '2026-11-13',
        testName: 'Blood Sugar',
      },
    ]);
  });

  it('a review that expired without being seen', () => {
    const v = visit({ outcome: 'EXPIRED', arrivalAt: daysAgo(70) });
    expect(facts([v]).facts.openItems).toEqual([
      { kind: 'REVIEW_EXPIRED', ref: 'V1', visitId: v._id.toString(), date: '2026-09-07' },
    ]);
  });

  it('a referral not yet completed (target no-show, day-end, still waiting or missed)', () => {
    const noShow = visit({ outcome: 'NO_SHOW', deptCode: 'N', arrivalAt: daysAgo(50) });
    const r1 = visit({
      outcome: 'REFERRED',
      arrivalAt: daysAgo(50),
      referredToVisitId: noShow._id,
    });
    const dayEnd = visit({ outcome: 'NOT_SEEN_DAY_END', deptCode: 'O', arrivalAt: daysAgo(40) });
    const r2 = visit({
      outcome: 'REFERRED',
      arrivalAt: daysAgo(40),
      referredToVisitId: dayEnd._id,
    });
    const missed = visit({ status: 'MISSED', outcome: null, deptCode: 'O', arrivalAt: daysAgo(1) });
    const r3 = visit({ outcome: 'REFERRED', arrivalAt: daysAgo(1), referredToVisitId: missed._id });
    const items = facts([noShow, r1, dayEnd, r2, missed, r3]).facts.openItems.filter(
      (i) => i.kind === 'REFERRAL_NOT_COMPLETED',
    );
    expect(
      items.map((i) => [i.visitId, i.kind === 'REFERRAL_NOT_COMPLETED' && i.targetDept]),
    ).toEqual([
      [r3._id.toString(), 'O'],
      [r2._id.toString(), 'O'],
      [r1._id.toString(), 'N'],
    ]);
  });

  it('a referral is done once the target was seen: TESTS_PENDING, REPORTS_READY, EXPIRED, TREATED, a review waiting', () => {
    const targets = [
      visit({ status: 'TESTS_PENDING', outcome: null, deptCode: 'N', arrivalAt: daysAgo(30) }),
      visit({ status: 'REPORTS_READY', outcome: null, deptCode: 'N', arrivalAt: daysAgo(25) }),
      visit({ outcome: 'EXPIRED', deptCode: 'N', arrivalAt: daysAgo(20) }),
      visit({ outcome: 'TREATED', deptCode: 'N', arrivalAt: daysAgo(15) }),
      visit({
        lane: 'REVIEW',
        status: 'WAITING',
        outcome: null,
        deptCode: 'N',
        arrivalAt: daysAgo(10),
      }),
      visit({ lane: 'REVIEW', outcome: 'NO_SHOW', deptCode: 'N', arrivalAt: daysAgo(5) }),
    ];
    const referrers = targets.map((t) =>
      visit({ outcome: 'REFERRED', arrivalAt: t.arrivalAt, referredToVisitId: t._id }),
    );
    const items = facts([...targets, ...referrers]).facts.openItems;
    expect(items.filter((i) => i.kind === 'REFERRAL_NOT_COMPLETED')).toEqual([]);
  });

  it('earlier red flags: sent to Emergency, or kept in OPD', () => {
    const er = visit({
      outcome: 'EMERGENCY',
      triage: { redFlags: ['CARDIAC'], symptoms: ['CHEST_PAIN'] },
      arrivalAt: daysAgo(30),
      consult: {},
    });
    const kept = visit({ triage: { redFlags: ['BITE'], symptoms: [] }, arrivalAt: daysAgo(20) });
    const items = facts([er, kept]).facts.openItems;
    expect(items).toEqual([
      {
        kind: 'RED_FLAG',
        ref: 'V2',
        visitId: kept._id.toString(),
        date: '2026-10-27',
        redFlags: ['BITE'],
        redirected: false,
      },
      {
        kind: 'RED_FLAG',
        ref: 'V1',
        visitId: er._id.toString(),
        date: '2026-10-17',
        redFlags: ['CARDIAC'],
        redirected: true,
      },
    ]);
  });

  it('a plain treated visit has no open items', () => {
    expect(facts([visit()], [order(visit())]).facts.openItems).toEqual([]);
  });
});

describe('not recorded', () => {
  it('lists empty chief complaint / notes / advice of consulted visits and result notes of completed tests', () => {
    const v = visit({ consult: { chiefComplaint: 'Cough' }, arrivalAt: daysAgo(5) });
    const t = order(v, { resultNote: null });
    expect(facts([v], [t]).facts.notRecorded).toEqual([
      { ref: 'V1', visitId: v._id.toString(), field: 'notes' },
      { ref: 'V1', visitId: v._id.toString(), field: 'advice' },
      {
        ref: 'V1',
        visitId: v._id.toString(),
        field: 'resultNote',
        testName: 'Complete Blood Count',
      },
    ]);
  });

  it('review notes / advice count as recorded; Emergency redirects expect nothing', () => {
    const reviewed = visit({
      consult: { chiefComplaint: 'Headache' },
      review: { notes: 'CT normal', advice: 'Diary' },
    });
    const er = visit({ outcome: 'EMERGENCY', consult: {} });
    expect(facts([reviewed, er]).facts.notRecorded).toEqual([]);
  });
  it('a REVIEW-lane visit still waiting had its first consult, so empty notes are "not recorded"', () => {
    const v = visit({
      lane: 'REVIEW',
      status: 'WAITING',
      outcome: null,
      consult: { chiefComplaint: 'Seizure' },
      arrivalAt: daysAgo(1),
    });
    expect(facts([v]).facts.notRecorded.map((n) => n.field)).toEqual(['notes', 'advice']);
  });
});
