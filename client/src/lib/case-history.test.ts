import { describe, expect, it } from 'vitest';
import type { CaseHistoryResponse } from '@/api/types';
import en from '@/i18n/en.json';
import { SAMPLE_CASE_FACTS } from '@/pages/dev/case-history-fixtures';
import {
  caseHistoryState,
  citedVisitIds,
  countsLine,
  formatDay,
  monthRange,
  notRecordedText,
  openItemText,
  timelineGroups,
} from './case-history';
import { keysForEvent, qk } from './socket-invalidation';

const dept = (c: string) => en.domain.dept[c as keyof typeof en.domain.dept];

describe('caseHistoryState', () => {
  const ready: CaseHistoryResponse = {
    firstVisit: false,
    facts: SAMPLE_CASE_FACTS,
    summary: null,
    stale: false,
  };
  it('loading → error → firstVisit / ready', () => {
    expect(caseHistoryState({ isError: false })).toBe('loading');
    expect(caseHistoryState({ isError: true })).toBe('error');
    expect(
      caseHistoryState({ isError: false, data: { ...ready, firstVisit: true, facts: null } }),
    ).toBe('firstVisit');
    expect(caseHistoryState({ isError: false, data: ready })).toBe('ready');
    // E30/E35: every previous visit is past the lookback → not "First visit".
    const olderOnly = {
      ...ready,
      facts: {
        ...SAMPLE_CASE_FACTS,
        counts: { ...SAMPLE_CASE_FACTS.counts, visits: 0, omitted: 2 },
      },
    };
    expect(caseHistoryState({ isError: false, data: olderOnly })).toBe('olderOnly');
    // Data kept from an earlier fetch wins over a failed refetch.
    expect(caseHistoryState({ isError: true, data: ready })).toBe('ready');
  });
});

describe('counts line (§8A.7)', () => {
  it('month range within a year, across years and in one month', () => {
    expect(monthRange('2026-03-12', '2026-10-24')).toBe('Mar–Oct 2026');
    expect(monthRange('2025-12-30', '2026-02-01')).toBe('Dec 2025–Feb 2026');
    expect(monthRange('2026-10-01', '2026-10-24')).toBe('Oct 2026');
    expect(monthRange('', '')).toBe('');
  });

  it('"4 previous visits (Mar–Oct 2026) · Neurology ×2 · General Medicine ×2"', () => {
    expect(countsLine(SAMPLE_CASE_FACTS.counts, dept)).toBe(
      `4 previous visits (Mar–Oct 2026) · ${dept('N')} ×2 · ${dept('M')} ×2`,
    );
    expect(
      countsLine(
        {
          visits: 1,
          firstDate: '2026-10-24',
          lastDate: '2026-10-24',
          byDept: [{ dept: 'O', count: 1 }],
          omitted: 0,
        },
        dept,
      ),
    ).toBe(`1 previous visit (Oct 2026) · ${dept('O')} ×1`);
  });

  it('formatDay reads an IST date without shifting it', () => {
    expect(formatDay('2026-03-12')).toBe('12 Mar 2026');
  });
});

describe('open items and not recorded → i18n keys that exist', () => {
  const has = (key: string) =>
    key
      .split('.')
      .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en) !== undefined;

  it('every open-item kind', () => {
    const items = [
      ...SAMPLE_CASE_FACTS.openItems,
      {
        kind: 'REFERRAL_NOT_COMPLETED' as const,
        ref: 'V1',
        visitId: 's1',
        date: '2026-03-12',
        targetDept: 'N' as const,
        targetRef: null,
      },
      {
        kind: 'RED_FLAG' as const,
        ref: 'V1',
        visitId: 's1',
        date: '2026-03-12',
        redFlags: ['BITE' as const],
        redirected: true,
      },
    ];
    const texts = items.map((i) => openItemText(i, dept));
    for (const x of texts) expect(has(x.key), x.key).toBe(true);
    expect(texts[0]).toEqual({
      key: 'doctor.caseHistory.open.testPending',
      params: { test: 'Blood Sugar', date: '24 Oct 2026' },
    });
    expect(texts[3]!.params).toEqual({ dept: dept('N'), date: '12 Mar 2026' });
    expect(texts[2]!.key).toBe('doctor.caseHistory.open.redFlag');
    expect(texts[4]!.key).toBe('doctor.caseHistory.open.redirected');
  });

  it('every not-recorded field', () => {
    for (const field of ['chiefComplaint', 'notes', 'advice', 'resultNote'] as const) {
      expect(has(notRecordedText({ ref: 'V1', visitId: 's', field, testName: 'CBC' }).key)).toBe(
        true,
      );
    }
    expect(
      notRecordedText({ ref: 'V1', visitId: 's', field: 'resultNote', testName: 'CT Scan' }).params,
    ).toEqual({ test: 'CT Scan' });
  });
});

describe('timeline groups (E34) and cited visits (AC29)', () => {
  it('a referral chain is one group; other visits are their own', () => {
    expect(timelineGroups(SAMPLE_CASE_FACTS.timeline).map((g) => g.map((e) => e.ref))).toEqual([
      ['V4'],
      ['V3'],
      ['V2', 'V1'],
    ]);
  });

  it('cited visits = every visit a chip points at, once each', () => {
    expect(citedVisitIds(SAMPLE_CASE_FACTS).sort()).toEqual(['s1', 's2', 's3', 's4']);
  });
});

describe('live refetch', () => {
  it('visit:changed and tests:changed refetch the case history (it sits under the visit key)', () => {
    const key = qk.caseHistory('v1');
    for (const event of ['visit:changed', 'tests:changed', 'queue:changed'] as const) {
      const prefixes = keysForEvent(event, { dept: 'N' });
      expect(prefixes.some((p) => p.every((part, i) => key[i] === part))).toBe(true);
    }
  });
});
