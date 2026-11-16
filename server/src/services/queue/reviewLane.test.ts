import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { istDateTime } from '../../lib/date.js';
import type { DoctorStatus } from '../../models/enums.js';
import { callableReviews, computeReviewLaneOrder, isReviewCallableBy } from './reviewLane.js';
import type { QueueVisit } from './types.js';

const t = (hhmm: string) => istDateTime('2026-11-16', hhmm);
const P = new Types.ObjectId();
const O = new Types.ObjectId().toString();
type V = QueueVisit & { name: string };
const rv = (name: string, arrival: string, extra: Partial<V> = {}): V => ({
  name,
  band: 'ROUTINE',
  arrivalAt: t(arrival),
  reviewToken: `MR-00${name.length}`,
  ...extra,
});

describe('Review lane — §7.3', () => {
  it('orders by check-in time, oldest first', () => {
    const order = computeReviewLaneOrder([rv('B', '10:10'), rv('A', '10:00'), rv('C', '10:20')]);
    expect(order.map((v) => v.name)).toEqual(['A', 'B', 'C']);
  });

  it('applies the same "after N" rejoin insertion (approved Q2)', () => {
    const vs = [
      rv('A', '10:00'),
      rv('B', '10:10'),
      rv('C', '10:20'),
      rv('R', '10:30', { rejoinPosition: 2, rejoinedAt: t('10:40') }),
    ];
    expect(computeReviewLaneOrder(vs).map((v) => v.name)).toEqual(['A', 'B', 'R', 'C']);
    const early = rv('R', '09:00', { rejoinPosition: 2, rejoinedAt: t('10:40') });
    expect(
      computeReviewLaneOrder([rv('A', '10:00'), rv('B', '10:10'), early]).map((v) => v.name),
    ).toEqual(['R', 'A', 'B']);
  });

  const reserved = rv('A', '11:00', { preferredDoctorId: P, reviewReservedUntil: t('11:30') });

  it('reserved for 30 min: only the preferred doctor at 11:29, any dept doctor at 11:30', () => {
    expect(isReviewCallableBy(reserved, P.toString(), t('11:29'), 'AVAILABLE')).toBe(true);
    expect(isReviewCallableBy(reserved, O, t('11:29'), 'AVAILABLE')).toBe(false);
    expect(isReviewCallableBy(reserved, O, t('11:30'), 'AVAILABLE')).toBe(true);
  });

  it('preferred doctor OFF_DUTY or not rostered → open to the dept immediately (E7, E8)', () => {
    expect(isReviewCallableBy(reserved, O, t('11:05'), 'OFF_DUTY')).toBe(true);
    expect(isReviewCallableBy(reserved, O, t('11:05'), undefined)).toBe(true);
  });

  it('preferred doctor on BREAK keeps the reservation', () => {
    expect(isReviewCallableBy(reserved, O, t('11:05'), 'BREAK')).toBe(false);
  });

  it('callableReviews filters per doctor and keeps lane order', () => {
    const vs = [reserved, rv('B', '11:10')];
    const statuses = new Map<string, DoctorStatus>([[P.toString(), 'BUSY']]);
    expect(callableReviews(vs, O, t('11:15'), statuses).map((v) => v.name)).toEqual(['B']);
    expect(callableReviews(vs, P.toString(), t('11:15'), statuses).map((v) => v.name)).toEqual([
      'A',
      'B',
    ]);
  });
});
