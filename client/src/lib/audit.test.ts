import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import {
  AUDIT_FILTER_ACTIONS,
  auditDetail,
  auditSearch,
  pageCount,
  pageRange,
  parseAuditParams,
} from './audit';

const TODAY = '2026-11-23';
const p = (s: string) => new URLSearchParams(s);

describe('audit filters (§11.2g)', () => {
  it('defaults to today, all actions, all depts, page 1', () => {
    expect(parseAuditParams(p(''), TODAY)).toEqual({
      from: TODAY,
      to: TODAY,
      action: null,
      dept: null,
      page: 1,
    });
  });
  it('reads valid params, swaps a reversed range, drops junk', () => {
    expect(
      parseAuditParams(p('from=2026-11-23&to=2026-11-20&action=BAND_CHANGED&dept=N&page=3'), TODAY),
    ).toEqual({ from: '2026-11-20', to: '2026-11-23', action: 'BAND_CHANGED', dept: 'N', page: 3 });
    expect(parseAuditParams(p('from=yesterday&action=DROP&dept=X&page=-1'), TODAY)).toEqual({
      from: TODAY,
      to: TODAY,
      action: null,
      dept: null,
      page: 1,
    });
  });
  it('API query covers whole IST days', () => {
    const q = new URLSearchParams(
      auditSearch({ from: '2026-11-20', to: '2026-11-23', action: 'CHECK_IN', dept: 'M', page: 2 }),
    );
    expect(q.get('from')).toBe('2026-11-19T18:30:00.000Z');
    expect(q.get('to')).toBe('2026-11-23T18:29:59.999Z');
    expect(q.get('action')).toBe('CHECK_IN');
    expect(q.get('dept')).toBe('M');
    expect(q.get('page')).toBe('2');
    expect(q.get('limit')).toBe('50');
  });
  it('every filter action has a label', () => {
    for (const a of AUDIT_FILTER_ACTIONS) expect(en.staff.audit.actions[a]).toBeTruthy();
  });
});

describe('pagination', () => {
  it('ranges and page counts', () => {
    expect(pageRange(1, 50, 312)).toEqual({ first: 1, last: 50, total: 312 });
    expect(pageRange(7, 50, 312)).toEqual({ first: 301, last: 312, total: 312 });
    expect(pageRange(1, 50, 0)).toBeNull();
    expect(pageCount(50, 312)).toBe(7);
    expect(pageCount(50, 0)).toBe(1);
  });
});

describe('auditDetail: readable "what happened"', () => {
  const d = (action: string, details: Record<string, unknown>) =>
    auditDetail({ action: action as never, details }, (k) => (k === 'XRAY' ? 'X-ray' : k));
  it.each([
    [
      'CALL_NEXT',
      { lane: 'NEW', band: 'URGENT', waitMinutes: 41.6 },
      'call',
      { band: 'Urgent', minutes: 42 },
    ],
    [
      'CALL_SPECIFIC',
      { lane: 'REVIEW', band: 'ROUTINE', waitMinutes: 3 },
      'callReview',
      { minutes: 3, band: 'Routine' },
    ],
    [
      'BAND_CHANGED',
      { from: 'ROUTINE', to: 'PRIORITY' },
      'band',
      { from: 'Routine', to: 'Priority' },
    ],
    [
      'RED_FLAG_OVERRIDDEN',
      { redFlags: ['CARDIAC'], band: 'URGENT' },
      'keptInOpd',
      { flags: 'Chest pain with warning signs', band: 'Urgent' },
    ],
    [
      'REDIRECT_EMERGENCY',
      { redFlags: ['STROKE', 'POISONING'] },
      'emergency',
      { flags: 'Possible stroke signs; Poisoning' },
    ],
    ['NOT_HERE', { secondMiss: true }, 'notHereSecond', {}],
    ['REJOIN', { rejoinPosition: 2 }, 'rejoin', { n: 2 }],
    [
      'REFERRAL',
      { targetDept: 'N', band: 'PRIORITY' },
      'referral',
      { dept: 'Neurology', band: 'Priority' },
    ],
    ['CHECK_IN', { reviewToken: 'MR-004' }, 'checkIn', { token: 'MR-004' }],
    ['TEST_CANCELLED', { testKey: 'XRAY' }, 'testCancelled', { test: 'X-ray' }],
    [
      'ROSTER_CHANGED',
      { from: { status: 'AVAILABLE', roomCode: '101' }, to: { status: 'BREAK' } },
      'rosterStatus',
      { from: 'Available', to: 'Break' },
    ],
    [
      'ROSTER_CHANGED',
      { from: { status: 'AVAILABLE', roomCode: '101' }, to: { roomCode: '103' } },
      'rosterRoom',
      { from: '101', to: '103' },
    ],
  ])('%s', (action, details, key, vars) => {
    expect(d(action, details)).toEqual({ key, vars });
    expect(en.staff.audit.detail[key as keyof typeof en.staff.audit.detail]).toBeTruthy();
  });
  it('an old call entry without the wait (seed / before Prompt 13) has no line', () => {
    expect(d('CALL_NEXT', { lane: 'NEW' })).toBeNull();
  });
});
