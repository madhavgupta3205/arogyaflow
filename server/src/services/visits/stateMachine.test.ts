import { describe, expect, it } from 'vitest';
import { LANES, VISIT_STATUSES, type Lane, type VisitStatus } from '../../models/enums.js';
import { assertTransition, canTransition, TRANSITIONS, type TransitionId } from './stateMachine.js';

// Expected from-states written out from PRD §6.3 (+ E24 split of T16).
const EXPECTED: Record<Exclude<TransitionId, 'T1' | 'T2'>, [VisitStatus, Lane][]> = {
  T3: [['WAITING', 'NEW']],
  T4: [
    ['CALLED', 'NEW'],
    ['CALLED', 'REVIEW'],
  ],
  T5: [
    ['CALLED', 'NEW'],
    ['CALLED', 'REVIEW'],
  ],
  T6: [
    ['MISSED', 'NEW'],
    ['MISSED', 'REVIEW'],
  ],
  T7: [
    ['MISSED', 'NEW'],
    ['MISSED', 'REVIEW'],
  ],
  T8: [['IN_CONSULT', 'NEW']],
  T9: [['IN_CONSULT', 'NEW']],
  T10: [['IN_CONSULT', 'NEW']],
  T11: [
    ['TESTS_PENDING', 'NEW'],
    ['TESTS_PENDING', 'REVIEW'],
  ],
  T12: [
    ['REPORTS_READY', 'NEW'],
    ['REPORTS_READY', 'REVIEW'],
  ],
  T13: [
    ['REPORTS_READY', 'NEW'],
    ['REPORTS_READY', 'REVIEW'],
    ['TESTS_PENDING', 'NEW'],
    ['TESTS_PENDING', 'REVIEW'],
  ],
  T14: [['WAITING', 'REVIEW']],
  T15_COMPLETE: [['IN_CONSULT', 'REVIEW']],
  T15_TESTS: [['IN_CONSULT', 'REVIEW']],
  T15_REFER: [['IN_CONSULT', 'REVIEW']],
  T16_NEW: [
    ['WAITING', 'NEW'],
    ['CALLED', 'NEW'],
  ],
  T16_REVIEW: [
    ['WAITING', 'REVIEW'],
    ['CALLED', 'REVIEW'],
  ],
  T16_MISSED: [
    ['MISSED', 'NEW'],
    ['MISSED', 'REVIEW'],
  ],
};

describe('§6.3 transition table', () => {
  for (const [id, allowed] of Object.entries(EXPECTED) as [TransitionId, [VisitStatus, Lane][]][]) {
    it(`${id}: allowed exactly from ${allowed.map((a) => a.join('/')).join(', ')}`, () => {
      for (const status of VISIT_STATUSES) {
        for (const lane of LANES) {
          const ok = allowed.some(([s, l]) => s === status && l === lane);
          expect(canTransition({ status, lane }, id), `${status}/${lane}`).toBe(ok);
          if (!ok) expect(() => assertTransition({ status, lane }, id)).toThrow(/not allowed/);
        }
      }
    });
  }

  it('to-states and outcomes match §6.3', () => {
    expect(TRANSITIONS.T1.to).toBe('WAITING');
    expect(TRANSITIONS.T2).toMatchObject({ to: 'COMPLETED', outcome: 'EMERGENCY' });
    expect(TRANSITIONS.T7).toMatchObject({ to: 'COMPLETED', outcome: 'NO_SHOW' });
    expect(TRANSITIONS.T8).toMatchObject({ to: 'COMPLETED', outcome: 'TREATED' });
    expect(TRANSITIONS.T10).toMatchObject({ to: 'COMPLETED', outcome: 'REFERRED' });
    expect(TRANSITIONS.T13).toMatchObject({ to: 'COMPLETED', outcome: 'EXPIRED' });
    expect(TRANSITIONS.T16_NEW).toMatchObject({ to: 'COMPLETED', outcome: 'NOT_SEEN_DAY_END' });
    expect(TRANSITIONS.T16_REVIEW.to).toBe('REPORTS_READY');
    expect(TRANSITIONS.T16_MISSED).toMatchObject({ to: 'COMPLETED', outcome: 'NO_SHOW' });
  });
});
