// PRD §8A.4: what the case history is built from.
import { describe, expect, it } from 'vitest';
import { buildSummaryInput, canonicalJson, hashInput, truncate } from './buildInput.js';
import { NOW, SETTINGS, daysAgo, order, source, visit } from './testHelpers.js';

const build = (...args: Parameters<typeof source>) =>
  buildSummaryInput(source(...args), SETTINGS, NOW);

describe('buildSummaryInput — which visits (§8A.4)', () => {
  it('E30: no previous visits → firstVisit, nothing included', () => {
    const b = build([]);
    expect(b.firstVisit).toBe(true);
    expect(b.input.visits).toEqual([]);
    expect(b.refMap).toEqual({});
  });

  it('excludes the current visit even if it is passed among the others', () => {
    const src = source([visit()]);
    src.others.push(src.current);
    const b = buildSummaryInput(src, SETTINGS, NOW);
    expect(b.includedVisitIds).not.toContain(src.current._id.toString());
    expect(b.input.visits).toHaveLength(1);
  });

  it('excludes NEW-lane NO_SHOW and NOT_SEEN_DAY_END; keeps EXPIRED (approved Q1), EMERGENCY, REFERRED', () => {
    const keep = [
      visit({ outcome: 'EXPIRED' }),
      visit({ outcome: 'EMERGENCY' }),
      visit({ outcome: 'REFERRED' }),
      visit({ outcome: 'TREATED' }),
    ];
    const drop = [visit({ outcome: 'NO_SHOW' }), visit({ outcome: 'NOT_SEEN_DAY_END' })];
    const b = build([...keep, ...drop]);
    expect(new Set(b.includedVisitIds)).toEqual(new Set(keep.map((v) => v._id.toString())));
  });

  it('keeps a REVIEW-lane NO_SHOW: its first consult, tests and fusion still happened', () => {
    const v = visit({ lane: 'REVIEW', outcome: 'NO_SHOW', deptCode: 'N', fusionStatus: 'READY' });
    const b = build([v], [order(v)]);
    expect(b.firstVisit).toBe(false);
    expect(b.input.visits).toHaveLength(1);
    expect(b.input.visits[0]).toMatchObject({
      lane: 'REVIEW',
      outcome: 'NO_SHOW',
      fusionStatus: 'READY',
    });
    expect(b.input.visits[0]!.tests).toHaveLength(1);
  });

  it('excludes NEW-lane visits not seen yet (WAITING, CALLED, IN_CONSULT, MISSED); keeps TESTS_PENDING / REPORTS_READY', () => {
    const notSeen = (['WAITING', 'CALLED', 'IN_CONSULT', 'MISSED'] as const).map((status) =>
      visit({ status, outcome: null }),
    );
    const open = (['TESTS_PENDING', 'REPORTS_READY'] as const).map((status) =>
      visit({ status, outcome: null }),
    );
    const b = build([...notSeen, ...open]);
    expect(new Set(b.includedVisitIds)).toEqual(new Set(open.map((v) => v._id.toString())));
  });

  it('keeps REVIEW-lane visits in WAITING, CALLED, IN_CONSULT and MISSED (first consult done)', () => {
    const reviews = (['WAITING', 'CALLED', 'IN_CONSULT', 'MISSED'] as const).map((status) =>
      visit({ lane: 'REVIEW', status, outcome: null }),
    );
    const b = build(reviews);
    expect(new Set(b.includedVisitIds)).toEqual(new Set(reviews.map((v) => v._id.toString())));
  });

  it('a patient waiting for a Neurology review, seen in Medicine meanwhile, gets that visit (not "First visit")', () => {
    const neuro = visit({
      deptCode: 'N',
      lane: 'REVIEW',
      status: 'WAITING',
      outcome: null,
      arrivalAt: daysAgo(0, '09:00'),
      consult: {
        chiefComplaint: 'Seizure',
        notes: 'MRI + PET ordered',
        advice: 'Tab. Levetiracetam 500 mg BD',
      },
      fusionStatus: 'READY',
    });
    const src = source([neuro], [order(neuro, { testKey: 'CT' })]);
    src.current.deptCode = 'M';
    const b = buildSummaryInput(src, SETTINGS, NOW);
    expect(b.firstVisit).toBe(false);
    expect(b.input.visits).toHaveLength(1);
    expect(b.input.visits[0]).toMatchObject({
      dept: 'N',
      lane: 'REVIEW',
      status: 'WAITING',
      notes: 'MRI + PET ordered',
      fusionStatus: 'READY',
    });
    expect(b.input.visits[0]!.tests.map((t) => t.testKey)).toEqual(['CT']);
  });

  it('only a no-show before → still firstVisit (nothing clinical happened)', () => {
    expect(build([visit({ outcome: 'NO_SHOW' })]).firstVisit).toBe(true);
  });

  it('summaryLookbackDays: older visits are left out and counted as omitted (E35)', () => {
    const recent = visit({ arrivalAt: daysAgo(364) });
    const old = visit({ arrivalAt: daysAgo(366) });
    const b = build([recent, old]);
    expect(b.includedVisitIds).toEqual([recent._id.toString()]);
    expect(b.omitted).toBe(1);
    const wide = buildSummaryInput(
      source([recent, old]),
      { ...SETTINGS, summaryLookbackDays: 400 },
      NOW,
    );
    expect(wide.includedVisitIds).toHaveLength(2);
    expect(wide.omitted).toBe(0);
  });

  it('E30/E35: only visits older than the lookback → not "First visit"; all counted as omitted', () => {
    const old = [visit({ arrivalAt: daysAgo(400) }), visit({ arrivalAt: daysAgo(500) })];
    const b = build([...old, visit({ arrivalAt: daysAgo(600), outcome: 'NO_SHOW' })]);
    expect(b.firstVisit).toBe(false);
    expect(b.input.visits).toEqual([]);
    expect(b.omitted).toBe(2);
  });

  it('omitted adds the lookback and summaryMaxVisits cuts', () => {
    const recent = Array.from({ length: 4 }, (_, i) => visit({ arrivalAt: daysAgo(i + 1) }));
    const b = buildSummaryInput(
      source([...recent, visit({ arrivalAt: daysAgo(700) })]),
      { ...SETTINGS, summaryMaxVisits: 3 },
      NOW,
    );
    expect(b.input.visits).toHaveLength(3);
    expect(b.omitted).toBe(2);
  });

  it('summaryMaxVisits: keeps the newest N, counts the rest as omitted', () => {
    const vs = Array.from({ length: 12 }, (_, i) => visit({ arrivalAt: daysAgo(i + 1) }));
    const b = build(vs);
    expect(b.input.visits).toHaveLength(10);
    expect(b.omitted).toBe(2);
    expect(b.includedVisitIds).toEqual(vs.slice(0, 10).map((v) => v._id.toString()));
    const three = buildSummaryInput(source(vs), { ...SETTINGS, summaryMaxVisits: 3 }, NOW);
    expect(three.input.visits).toHaveLength(3);
    expect(three.omitted).toBe(9);
  });

  it('newest first; V1 = the oldest included visit; refMap points at the visit ids', () => {
    const a = visit({ arrivalAt: daysAgo(30) });
    const b = visit({ arrivalAt: daysAgo(5) });
    const c = visit({ arrivalAt: daysAgo(90) });
    const r = build([a, b, c]);
    expect(r.input.visits.map((v) => v.ref)).toEqual(['V3', 'V2', 'V1']);
    expect(r.refMap).toEqual({
      V1: c._id.toString(),
      V2: a._id.toString(),
      V3: b._id.toString(),
    });
  });
});

describe('buildSummaryInput — fields (§8A.4)', () => {
  it('patient is age + gender only: no name or phone anywhere in the input', () => {
    const src = source([visit()]);
    const withPersonal = {
      ...src,
      patient: { ...src.patient, name: 'Gurpreet Singh', phone: '9876511003' },
    };
    const json = JSON.stringify(buildSummaryInput(withPersonal, SETTINGS, NOW).input);
    expect(json).not.toContain('Gurpreet');
    expect(json).not.toContain('9876511003');
    expect(buildSummaryInput(withPersonal, SETTINGS, NOW).input.patient).toEqual({
      age: 45,
      gender: 'M',
    });
  });

  it('per visit: date, dept, doctor name, lane, band, triage, notes, advice, review, outcome, fusion', () => {
    const v = visit({
      deptCode: 'N',
      lane: 'REVIEW',
      band: 'PRIORITY',
      triage: { symptoms: ['HEADACHE'], redFlags: [], summaryEn: 'Headache' },
      consult: { chiefComplaint: 'Headache', notes: 'Exam normal', advice: 'CT head' },
      review: { notes: 'CT normal', advice: 'Tab. Paracetamol 500 mg SOS' },
      fusionStatus: 'READY',
      arrivalAt: daysAgo(3, '09:30'),
    });
    const [iv] = build([v]).input.visits;
    expect(iv).toMatchObject({
      ref: 'V1',
      date: '2026-11-13',
      dept: 'N',
      doctor: 'Dr. A',
      lane: 'REVIEW',
      band: 'PRIORITY',
      outcome: 'TREATED',
      symptoms: ['HEADACHE'],
      triageSummary: 'Headache',
      chiefComplaint: 'Headache',
      notes: 'Exam normal',
      advice: 'CT head',
      reviewNotes: 'CT normal',
      reviewAdvice: 'Tab. Paracetamol 500 mg SOS',
      fusionStatus: 'READY',
    });
  });

  it('tests: name, status, result note and file NAMES only (no paths), oldest order first', () => {
    const v = visit();
    const t1 = order(v, { orderedAt: daysAgo(10, '10:05'), files: [{ originalName: 'cbc.pdf' }] });
    const t2 = order(v, {
      testKey: 'SUGAR',
      status: 'ORDERED',
      orderedAt: daysAgo(10, '10:06'),
      completedAt: null,
      resultNote: null,
      files: [],
    });
    const [iv] = build([v], [t2, t1]).input.visits;
    expect(iv!.tests.map((t) => [t.name, t.status, t.resultNote, t.files])).toEqual([
      ['Complete Blood Count', 'COMPLETED', 'Hb 13 g/dL', ['cbc.pdf']],
      ['Blood Sugar', 'ORDERED', undefined, []],
    ]);
    expect(JSON.stringify(iv)).not.toContain('path');
  });

  it('referral links: ref of the other end, or null when it is not included; the current visit is marked', () => {
    const src = source([]);
    const from = visit({
      outcome: 'REFERRED',
      arrivalAt: daysAgo(1),
      referredToVisitId: src.current._id,
    });
    src.current.referredFromVisitId = from._id;
    const noShowTarget = visit({ outcome: 'NO_SHOW', arrivalAt: daysAgo(50), deptCode: 'N' });
    const earlier = visit({
      outcome: 'REFERRED',
      arrivalAt: daysAgo(50),
      referredToVisitId: noShowTarget._id,
    });
    src.others.push(from, noShowTarget, earlier);
    const vs = buildSummaryInput(src, SETTINGS, NOW).input.visits;
    expect(vs.find((v) => v.visitId === from._id.toString())!.referredTo).toMatchObject({
      ref: null,
      current: true,
      dept: 'N',
    });
    expect(vs.find((v) => v.visitId === earlier._id.toString())!.referredTo).toMatchObject({
      ref: null,
      current: false,
      status: 'COMPLETED',
      outcome: 'NO_SHOW',
    });
  });

  it('the current visit gives today’s triage symptoms, band and summary only', () => {
    const b = build([visit()]);
    expect(b.input.current).toEqual({
      date: '2026-11-16',
      dept: 'N',
      lane: 'NEW',
      band: 'ROUTINE',
      symptoms: ['HEADACHE'],
      redFlags: [],
      triageSummary: 'Headache for 3 days',
    });
  });

  it('summaryFieldCharLimit cuts every long text field, ending in "…"', () => {
    const long = 'x'.repeat(700);
    const v = visit({
      consult: { chiefComplaint: long, notes: long, advice: long },
      review: { notes: long, advice: long },
    });
    const t = order(v, { resultNote: long });
    const [iv] = build([v], [t]).input.visits;
    for (const s of [
      iv!.chiefComplaint,
      iv!.notes,
      iv!.advice,
      iv!.reviewNotes,
      iv!.reviewAdvice,
      iv!.tests[0]!.resultNote,
    ]) {
      expect(s).toHaveLength(600);
      expect(s!.endsWith('…')).toBe(true);
    }
    const short = buildSummaryInput(
      source([v], [t]),
      { ...SETTINGS, summaryFieldCharLimit: 50 },
      NOW,
    );
    expect(short.input.visits[0]!.notes).toHaveLength(50);
  });

  it('E33: Hindi text is passed through unchanged (no transliteration)', () => {
    const v = visit({
      consult: { notes: 'सिर में तेज़ दर्द, उल्टी नहीं', advice: 'टैब. पैरासिटामोल 500 mg' },
    });
    const [iv] = build([v]).input.visits;
    expect(iv!.notes).toBe('सिर में तेज़ दर्द, उल्टी नहीं');
    expect(iv!.advice).toBe('टैब. पैरासिटामोल 500 mg');
  });
});

describe('truncate / canonical hash (§8A.9)', () => {
  it('truncate trims, cuts and drops empties', () => {
    expect(truncate('  hi  ', 10)).toBe('hi');
    expect(truncate('', 10)).toBeUndefined();
    expect(truncate(null, 10)).toBeUndefined();
    expect(truncate('abcdefghijk', 5)).toBe('abcd…');
  });

  it('canonical JSON ignores key order, so equal inputs hash equally', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
    expect(hashInput({ b: 1, a: 2 })).toBe(hashInput({ a: 2, b: 1 }));
  });

  it('the input hash changes when a result note is added (Phase 2 "Out of date")', () => {
    const v = visit();
    const t = order(v, { status: 'ORDERED', resultNote: null, completedAt: null });
    const before = build([v], [t]).inputHash;
    expect(build([v], [t]).inputHash).toBe(before);
    const after = build(
      [v],
      [{ ...t, status: 'COMPLETED', resultNote: 'Normal', completedAt: NOW }],
    ).inputHash;
    expect(after).not.toBe(before);
  });
});
