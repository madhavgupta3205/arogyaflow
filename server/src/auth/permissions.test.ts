import { describe, expect, it } from 'vitest';
import { PERMISSION_KEYS, can, type Actor, type Permission, type Scope } from './permissions.js';

// PRD §4.2, transcribed row by row: [STAFF, DOCTOR, TECHNICIAN, PUBLIC]
const MATRIX: Record<Permission, [Scope | null, Scope | null, Scope | null, Scope | null]> = {
  registerPatient: ['all', null, null, null],
  redirectEmergency: ['all', null, null, null],
  changeBand: ['all', 'ownPatient', null, null],
  checkInReview: ['all', null, null, null],
  rejoinMissed: ['all', null, null, null],
  editRoster: ['all', 'ownStatus', null, null],
  callPatient: [null, 'all', null, null],
  consultActions: [null, 'all', null, null],
  viewPatientHistory: [null, 'all', null, null],
  diagnostics: [null, null, 'all', null],
  viewStatsAudit: ['all', 'ownDept', null, null],
  demoControls: ['all', null, null, null],
  viewOwnVisit: [null, null, null, 'ownLink'],
  viewTvBoard: [null, null, null, 'all'],
  viewRules: [null, null, null, 'all'],
  // §17.8 additions (Prompt 10)
  runFusion: [null, 'all', 'all', null],
  viewFusionImage: [null, 'all', null, null],
  // §8A.2 (Prompt 12)
  caseSummary: [null, 'all', null, null],
};
const ACTORS: Actor[] = ['STAFF', 'DOCTOR', 'TECHNICIAN', 'PUBLIC'];

describe('§4.2 permission matrix', () => {
  it('has exactly the matrix rows (§4.2 + the Prompt 7/10/12 additions)', () => {
    expect(PERMISSION_KEYS.sort()).toEqual(Object.keys(MATRIX).sort());
    expect(PERMISSION_KEYS).toHaveLength(18);
  });

  const cases = Object.entries(MATRIX).flatMap(([action, scopes]) =>
    ACTORS.map((actor, i) => [action as Permission, actor, scopes[i] ?? null] as const),
  );
  it.each(cases)('%s × %s → %s', (action, actor, expected) => {
    expect(can(actor, action)).toBe(expected);
  });
});
