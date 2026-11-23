import { describe, expect, it } from 'vitest';
import { roleHome } from './auth';
import { buildChangeReason } from './change-reason';
import { formatCountdown, formatDate, isAfterTime } from './format';
import { rowTags } from './queue';
import { rejoinState } from './rejoin';
import { patientUrl, slipLaneLabel } from './slip';
import { keysForEvent, qk, staffRooms } from './socket-invalidation';

const LABELS = {
  OBSERVED: 'Observed condition',
  CLARIFIED: 'Patient clarified',
  CLINICAL: 'Clinical judgement',
  OTHER: 'Other',
};

describe('§11.1 redirect by role', () => {
  it('maps each role to its home', () => {
    expect(roleHome('STAFF')).toBe('/staff');
    expect(roleHome('DOCTOR')).toBe('/doctor');
    expect(roleHome('TECHNICIAN')).toBe('/diagnostics');
  });
});

describe('§8.9 band-change reason', () => {
  it('needs a choice; Other needs text', () => {
    expect(buildChangeReason({ choice: null, other: '' }, LABELS)).toBeNull();
    expect(buildChangeReason({ choice: 'CLINICAL', other: '' }, LABELS)).toBe('Clinical judgement');
    expect(buildChangeReason({ choice: 'OTHER', other: '   ' }, LABELS)).toBeNull();
    expect(buildChangeReason({ choice: 'OTHER', other: ' BP 180/110 ' }, LABELS)).toBe(
      'Other: BP 180/110',
    );
    expect(buildChangeReason({ choice: 'OTHER', other: 'x'.repeat(600) }, LABELS)!.length).toBe(
      500,
    );
  });
});

describe('§12.3 slip lane label (no band printed)', () => {
  it('URGENT → Urgent care, others → General, review → Reports review', () => {
    expect(slipLaneLabel('NEW', 'URGENT')).toBe('URGENT_CARE');
    expect(slipLaneLabel('NEW', 'PRIORITY')).toBe('GENERAL');
    expect(slipLaneLabel('NEW', 'ROUTINE')).toBe('GENERAL');
    expect(slipLaneLabel('REVIEW', 'URGENT')).toBe('REPORTS_REVIEW');
    expect(slipLaneLabel('REVIEW', null)).toBe('REPORTS_REVIEW');
  });
  it('builds the §12.2 patient link', () => {
    expect(patientUrl('http://10.0.0.5:5173/', '/p/Ab3dE5gH7j')).toBe(
      'http://10.0.0.5:5173/p/Ab3dE5gH7j',
    );
  });
});

describe('§11.2d rejoin', () => {
  const now = new Date('2026-11-18T05:00:00Z');
  it('open inside the window, closed after it or after maxRejoins', () => {
    expect(rejoinState({ rejoinCount: 0, rejoinDeadline: '2026-11-18T05:10:00Z' }, now, 1)).toBe(
      'OPEN',
    );
    expect(rejoinState({ rejoinCount: 0, rejoinDeadline: '2026-11-18T05:00:00Z' }, now, 1)).toBe(
      'WINDOW_OVER',
    );
    expect(rejoinState({ rejoinCount: 1, rejoinDeadline: '2026-11-18T05:10:00Z' }, now, 1)).toBe(
      'ALREADY_REJOINED',
    );
    expect(rejoinState({ rejoinCount: 1, rejoinDeadline: '2026-11-18T05:10:00Z' }, now, 2)).toBe(
      'OPEN',
    );
    expect(rejoinState({ rejoinCount: 0, rejoinDeadline: null }, now, 1)).toBe('WINDOW_OVER');
  });
});

describe('§11.2b row tags', () => {
  it('adds Rejoined and Capped to the stored tags', () => {
    expect(rowTags({ tags: ['FOLLOW_UP'], rejoinCount: 0 })).toEqual(['FOLLOW_UP']);
    expect(rowTags({ tags: [], rejoinCount: 1, capped: true })).toEqual(['REJOINED', 'CAPPED']);
    expect(rowTags({ tags: ['REJOINED'], rejoinCount: 1 })).toEqual(['REJOINED']);
  });
});

describe('formats', () => {
  it('countdown mm:ss, clamped at 00:00', () => {
    expect(formatCountdown(29 * 60_000 + 57_000)).toBe('29:57');
    expect(formatCountdown(999)).toBe('00:00');
    expect(formatCountdown(-5)).toBe('00:00');
  });
  it('dates in IST', () => {
    expect(formatDate('2026-09-15T20:00:00Z')).toMatch(/^16 Sept? 2026$/); // 01:30 IST next day
    expect(formatDate(undefined)).toBe('–');
  });
  it('§18 registrationCloseTime is compared on the IST clock', () => {
    expect(isAfterTime(new Date('2026-11-18T07:29:00Z'), '13:00')).toBe(false); // 12:59 IST
    expect(isAfterTime(new Date('2026-11-18T07:30:00Z'), '13:00')).toBe(true); // 13:00 IST
    expect(isAfterTime(new Date('2026-11-18T07:30:00Z'), 'bad')).toBe(false);
  });
});

describe('§15 socket events → query invalidation', () => {
  it('joins staff + every dept room', () => {
    expect(staffRooms()).toEqual(['staff', 'dept:M', 'dept:O', 'dept:N']);
  });
  it('queue:changed refetches that dept, the handoff list, search and lookups', () => {
    const keys = keysForEvent('queue:changed', { dept: 'O' });
    expect(keys).toContainEqual(qk.queue('O'));
    expect(keys).toContainEqual(qk.handoff);
    expect(keys).toContainEqual(qk.search);
    expect(keys).not.toContainEqual(qk.queue('M'));
  });
  it('an unknown dept falls back to every queue', () => {
    expect(keysForEvent('queue:changed', { dept: 'X' })).toContainEqual(qk.queues);
    expect(keysForEvent('roster:changed', null)).toEqual([
      qk.roster,
      qk.queues,
      qk.public,
      qk.audit,
    ]);
  });
  it('roster:changed refetches the roster and that dept’s counters', () => {
    expect(keysForEvent('roster:changed', { dept: 'N' })).toEqual([
      qk.roster,
      qk.queue('N'),
      qk.public,
      qk.audit,
    ]);
  });
  it('Prompt 13: queue, visit and test changes refetch the stats and the audit log', () => {
    for (const e of ['queue:changed', 'visit:called', 'visit:changed', 'tests:changed'] as const) {
      const keys = keysForEvent(e, { dept: 'M' });
      expect(keys).toContainEqual(qk.stats);
      expect(keys).toContainEqual(qk.audit);
    }
  });
  it('visit and test changes refetch queues, search and visit details', () => {
    for (const e of ['visit:changed', 'tests:changed'] as const) {
      const keys = keysForEvent(e, { publicId: 'x' });
      expect(keys).toContainEqual(qk.queues);
      expect(keys).toContainEqual(qk.visits);
    }
  });
});
