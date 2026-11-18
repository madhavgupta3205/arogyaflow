import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { LeanVisit } from '../queue/queries.js';
import { at } from '../../test/visitFixtures.js';
import { toPublicVisitCard } from './visitCard.js';

const visit = {
  _id: new Types.ObjectId(),
  publicId: 'AbCdEfGhIj',
  patientId: new Types.ObjectId(),
  deptCode: 'N',
  lane: 'NEW',
  status: 'TESTS_PENDING',
  token: 'N-004',
  date: '2026-11-16',
  band: 'URGENT',
  tags: ['REFERRAL'],
  triage: { chips: ['SEIZURE'], freeText: 'daura pada', redFlags: [], suggestedBand: 'URGENT' },
  arrivalAt: at('09:10'),
  calledAt: at('09:40'),
  consultStartAt: at('09:42'),
  consultEndAt: at('09:55'),
  consult: { notes: 'private notes' },
  reviewValidUntil: at('09:55', '2026-11-23'),
  rejoinCount: 0,
} as unknown as LeanVisit;

describe('toPublicVisitCard (§17.9, pure)', () => {
  const card = toPublicVisitCard({
    visit,
    dept: { name: 'Neurology', nameHi: 'न्यूरोलॉजी' },
    wait: null,
    almostTurnThreshold: 3,
    maxWaitMinutes: 90,
    missedRejoinMinutes: 30,
    room: null,
    doctorName: null,
    tests: [
      {
        testKey: 'MRI',
        status: 'COMPLETED',
        orderedAt: at('09:55'),
        completedAt: at('11:00'),
        location: { code: 'R-2', name: 'Radiology', nameHi: 'रेडियोलॉजी', floor: 'Ground' },
      },
      { testKey: 'PET', status: 'ORDERED', orderedAt: at('09:55'), location: null },
    ],
  });

  it('keeps only status-card fields', () => {
    const raw = JSON.stringify(card);
    expect(card).not.toHaveProperty('band');
    expect(raw).not.toContain('"URGENT"');
    for (const secret of [
      'SEIZURE',
      'daura',
      'private notes',
      'REFERRAL',
      visit.patientId.toString(),
    ]) {
      expect(raw).not.toContain(secret);
    }
    expect(card).toMatchObject({
      token: 'N-004',
      status: 'TESTS_PENDING',
      dept: { code: 'N', name: 'Neurology' },
    });
  });

  it('almostTurn only when WAITING with ahead ≤ the threshold', () => {
    expect(card.almostTurn).toBe(false);
    const waiting = { ...visit, status: 'WAITING' } as LeanVisit;
    const estimate = { minMinutes: 0, maxMinutes: 5 } as never;
    const make = (ahead: number) =>
      toPublicVisitCard({
        visit: waiting,
        dept: null,
        wait: { ahead, estimate },
        almostTurnThreshold: 3,
        maxWaitMinutes: 90,
        missedRejoinMinutes: 30,
        room: null,
        doctorName: null,
        tests: [],
      }).almostTurn;
    expect([0, 3, 4].map(make)).toEqual([true, true, false]);
  });

  it('lists tests with locations (§9.2) and a time-ordered timeline', () => {
    expect(card.tests).toEqual([
      {
        testKey: 'MRI',
        name: 'MRI (brain)',
        status: 'COMPLETED',
        location: expect.objectContaining({ code: 'R-2' }),
      },
      { testKey: 'PET', name: 'PET (brain)', status: 'ORDERED', location: null },
    ]);
    expect(card.timeline.map((t) => t.event)).toEqual([
      'REGISTERED',
      'CALLED',
      'CONSULT_STARTED',
      'TESTS_ORDERED',
      'TEST_DONE',
    ]);
  });

  const base = {
    dept: null,
    wait: null,
    almostTurnThreshold: 3,
    maxWaitMinutes: 90,
    missedRejoinMinutes: 30,
    room: null,
    doctorName: null,
    tests: [],
  };
  const make = (patch: Record<string, unknown>) =>
    toPublicVisitCard({ ...base, visit: { ...visit, ...patch } as LeanVisit });

  it('publicLane: Urgent care only for URGENT in the NEW lane (§13 F1)', () => {
    expect(make({ band: 'URGENT' }).publicLane).toBe('URGENT_CARE');
    expect(make({ band: 'PRIORITY' }).publicLane).toBe('GENERAL');
    expect(make({ band: 'ROUTINE' }).publicLane).toBe('GENERAL');
    expect(make({ band: 'URGENT', lane: 'REVIEW' }).publicLane).toBe('REPORTS_REVIEW');
  });

  it('maxWaitMinutes from Settings; rejoinUntil only while MISSED', () => {
    expect(card.maxWaitMinutes).toBe(90);
    expect(card.rejoinUntil).toBeNull();
    const missed = make({ status: 'MISSED', missedAt: at('10:00') });
    expect(missed.rejoinUntil).toEqual(at('10:30'));
    expect(make({ status: 'WAITING', missedAt: at('10:00') }).rejoinUntil).toBeNull();
  });

  it('advice only for COMPLETED + TREATED, from the last stage', () => {
    const consult = { notes: 'private notes', advice: 'Rest, fluids' };
    const review = { notes: 'review notes', advice: 'Continue tablets' };
    expect(make({ status: 'COMPLETED', outcome: 'TREATED', consult, review: {} }).advice).toBe(
      'Rest, fluids',
    );
    expect(
      make({ status: 'COMPLETED', outcome: 'TREATED', lane: 'REVIEW', consult, review }).advice,
    ).toBe('Continue tablets');
    expect(make({ status: 'COMPLETED', outcome: 'NO_SHOW', consult }).advice).toBeNull();
    expect(make({ status: 'TESTS_PENDING', consult }).advice).toBeNull();
    expect(
      make({ status: 'COMPLETED', outcome: 'TREATED', consult: { advice: '  ' } }).advice,
    ).toBeNull();
    const raw = JSON.stringify(make({ status: 'COMPLETED', outcome: 'TREATED', consult }));
    expect(raw).not.toContain('private notes');
  });
});
