import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '../../config/settingsDefaults.js';
import { istDateTime } from '../../lib/date.js';
import type { Band } from '../../models/enums.js';
import { computeNewLaneOrder } from './newLane.js';
import { toQueueSettings, type QueueVisit } from './types.js';

const S = toQueueSettings(SETTINGS_DEFAULTS);
const t = (hhmm: string) => istDateTime('2026-11-16', hhmm);

type V = QueueVisit & { name: string };
const v = (
  name: string,
  band: Band,
  arrival: string,
  token: string,
  extra: Partial<V> = {},
): V => ({
  name,
  band,
  arrivalAt: t(arrival),
  token,
  ...extra,
});
const order = (vs: V[], now: string, s = S) =>
  computeNewLaneOrder(vs, t(now), s).map((r) => r.visit.name);

describe('computeNewLaneOrder — §7.2', () => {
  it('worked example at 11:00: A Routine 10:00 (60), B Urgent 10:50 (70), C Priority 10:40 (50) → B, A, C', () => {
    const vs = [
      v('A', 'ROUTINE', '10:00', 'M-001'),
      v('B', 'URGENT', '10:50', 'M-003'),
      v('C', 'PRIORITY', '10:40', 'M-002'),
    ];
    const ranked = computeNewLaneOrder(vs, t('11:00'), S);
    expect(ranked.map((r) => r.visit.name)).toEqual(['B', 'A', 'C']);
    expect(ranked.map((r) => r.score)).toEqual([70, 60, 50]);
  });

  it('cap: 89 min is not capped (score decides); 90 min is capped and goes ahead of a higher score', () => {
    // U: Urgent, 31 min → 91. R: Routine 89 min → 89 (not capped) / 90 min → capped.
    expect(
      order([v('R', 'ROUTINE', '10:31', 'M-001'), v('U', 'URGENT', '11:29', 'M-002')], '12:00'),
    ).toEqual(['U', 'R']);
    const ranked = computeNewLaneOrder(
      [v('R', 'ROUTINE', '10:30', 'M-001'), v('U', 'URGENT', '11:29', 'M-002')],
      t('12:00'),
      S,
    );
    expect(ranked.map((r) => [r.visit.name, r.capped])).toEqual([
      ['R', true],
      ['U', false],
    ]);
  });

  it('capped patients go oldest arrival first, regardless of band', () => {
    const vs = [v('U', 'URGENT', '10:20', 'M-002'), v('R', 'ROUTINE', '10:00', 'M-001')];
    expect(order(vs, '12:00')).toEqual(['R', 'U']); // both capped (100 and 120 min)
  });

  it('reads the cap, band points and aging rate from Settings', () => {
    const vs = [v('R', 'ROUTINE', '10:30', 'M-001'), v('U', 'URGENT', '11:29', 'M-002')];
    expect(order(vs, '12:00', { ...S, maxWaitMinutes: 120 })).toEqual(['U', 'R']);
    const flat = { ...S, bandPoints: { URGENT: 0, PRIORITY: 0, ROUTINE: 0 } };
    expect(
      order(
        [v('A', 'ROUTINE', '10:00', 'M-001'), v('B', 'URGENT', '10:50', 'M-002')],
        '11:00',
        flat,
      ),
    ).toEqual(['A', 'B']);
    const noAging = { ...S, agingRate: 0 };
    expect(
      order(
        [v('A', 'ROUTINE', '09:00', 'M-001'), v('B', 'PRIORITY', '10:50', 'M-002')],
        '10:00',
        noAging,
      ),
    ).toEqual(['B', 'A']);
  });

  it('tie → earlier arrival → lower token number', () => {
    // P: Priority 10:30 → 30+30 = 60; U: Urgent 11:00 → 60. Equal score → earlier arrival.
    expect(
      order([v('U', 'URGENT', '11:00', 'M-001'), v('P', 'PRIORITY', '10:30', 'M-002')], '11:00'),
    ).toEqual(['P', 'U']);
    // Same arrival and band → lower token.
    expect(
      order([v('Y', 'ROUTINE', '10:00', 'M-010'), v('X', 'ROUTINE', '10:00', 'M-009')], '10:30'),
    ).toEqual(['X', 'Y']);
  });

  it('is computed at query time: the same visits order differently at a later `now`', () => {
    const vs = [v('A', 'ROUTINE', '10:00', 'M-001'), v('B', 'URGENT', '10:50', 'M-002')];
    expect(order(vs, '10:55')).toEqual(['B', 'A']);
    expect(order(vs, '11:30')).toEqual(['A', 'B']); // A capped at 90 min
  });
});

describe('rejoin insertion — §7.4 (approved Q1/Q13)', () => {
  const base = () => [
    v('W', 'ROUTINE', '10:00', 'M-001'),
    v('X', 'ROUTINE', '10:05', 'M-002'),
    v('Y', 'ROUTINE', '10:10', 'M-003'),
    v('Z', 'ROUTINE', '10:15', 'M-004'),
  ];

  it('rejoin after 2: placed after the first 2 patients of the computed order', () => {
    const r = v('R', 'ROUTINE', '10:20', 'M-005', { rejoinPosition: 2, rejoinedAt: t('10:40') });
    expect(order([...base(), r], '10:45')).toEqual(['W', 'X', 'R', 'Y', 'Z']);
  });

  it('goes to the end when fewer than 2 patients are waiting', () => {
    const r = v('R', 'ROUTINE', '10:20', 'M-005', { rejoinPosition: 2, rejoinedAt: t('10:40') });
    expect(order([v('W', 'ROUTINE', '10:00', 'M-001'), r], '10:45')).toEqual(['W', 'R']);
  });

  it('never pushes the rejoined patient below their natural position', () => {
    const r = v('R', 'ROUTINE', '09:00', 'M-000', { rejoinPosition: 2, rejoinedAt: t('10:40') });
    expect(order([...base(), r], '10:45')).toEqual(['R', 'W', 'X', 'Y', 'Z']);
  });

  it('slot moves up as it is decremented (after each claim)', () => {
    const r = (pos: number) =>
      v('R', 'ROUTINE', '10:20', 'M-005', { rejoinPosition: pos, rejoinedAt: t('10:40') });
    expect(order([...base(), r(1)], '10:45')).toEqual(['W', 'R', 'X', 'Y', 'Z']);
    expect(order([...base(), r(0)], '10:45')).toEqual(['R', 'W', 'X', 'Y', 'Z']);
  });

  it('multiple rejoined patients on the same slot go in rejoin-time order', () => {
    const r1 = v('R1', 'ROUTINE', '10:25', 'M-006', { rejoinPosition: 2, rejoinedAt: t('10:41') });
    const r2 = v('R2', 'ROUTINE', '10:20', 'M-005', { rejoinPosition: 2, rejoinedAt: t('10:42') });
    expect(order([r2, ...base(), r1], '10:45')).toEqual(['W', 'X', 'R1', 'R2', 'Y', 'Z']);
  });
});
