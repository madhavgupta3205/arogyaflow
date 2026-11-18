import { describe, expect, it } from 'vitest';
import { formatClock, formatMinutes, formatRange, minutesBetween, formatElapsed } from './format';

describe('formatClock', () => {
  it('shows 24-hour IST time as HH:MM', () => {
    expect(formatClock('2026-11-17T10:42:00+05:30')).toBe('10:42');
    expect(formatClock('2026-11-17T05:12:00Z')).toBe('10:42');
    expect(formatClock('2026-11-17T14:05:00+05:30')).toBe('14:05');
  });
  it('accepts Date and epoch ms', () => {
    const d = new Date('2026-11-17T09:07:00+05:30');
    expect(formatClock(d)).toBe('09:07');
    expect(formatClock(d.getTime())).toBe('09:07');
  });
  it('shows midnight as 00:00, not 24:00', () => {
    expect(formatClock('2026-11-17T00:00:00+05:30')).toBe('00:00');
  });
  it('returns a dash for missing or invalid input', () => {
    expect(formatClock(null)).toBe('–');
    expect(formatClock(undefined)).toBe('–');
    expect(formatClock('not a date')).toBe('–');
  });
});

describe('formatMinutes', () => {
  it('formats whole minutes', () => {
    expect(formatMinutes(42)).toBe('42 min');
    expect(formatMinutes(0)).toBe('0 min');
  });
  it('rounds and clamps negatives to 0', () => {
    expect(formatMinutes(41.6)).toBe('42 min');
    expect(formatMinutes(-3)).toBe('0 min');
  });
  it('returns a dash for non-finite input', () => {
    expect(formatMinutes(Number.NaN)).toBe('–');
  });
});

describe('formatRange', () => {
  it('uses an en dash', () => {
    expect(formatRange(25, 40)).toBe('25–40 min');
  });
  it('collapses equal ends and orders swapped ends', () => {
    expect(formatRange(15, 15)).toBe('15 min');
    expect(formatRange(40, 25)).toBe('25–40 min');
  });
  it('returns a dash for non-finite input', () => {
    expect(formatRange(Number.NaN, 5)).toBe('–');
  });
});

describe('minutesBetween', () => {
  it('floors whole minutes and never goes negative', () => {
    expect(minutesBetween('2026-11-17T10:00:00Z', '2026-11-17T10:42:59Z')).toBe(42);
    expect(minutesBetween('2026-11-17T11:00:00Z', '2026-11-17T10:00:00Z')).toBe(0);
  });
});

describe('formatElapsed (timer since call)', () => {
  it('is mm:ss under an hour and h:mm:ss after, never negative', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(161_000)).toBe('02:41');
    expect(formatElapsed(3_761_000)).toBe('1:02:41');
    expect(formatElapsed(-5000)).toBe('00:00');
  });
});
