import { describe, expect, it } from 'vitest';
import { averageConsultMinutes, countActiveDoctors, estimateWait, round5 } from './estimateWait.js';

describe('estimateWait — §7.7', () => {
  it('ahead = 0 → "You are next"', () => {
    expect(estimateWait({ ahead: 0, activeDoctors: 2, avgConsultMinutes: 5 })).toEqual({
      kind: 'NEXT',
    });
  });

  it('ceil(ahead × avg / doctors) with the 0.8–1.3 range rounded to 5 ("20–35 min")', () => {
    expect(estimateWait({ ahead: 5, activeDoctors: 1, avgConsultMinutes: 5 })).toEqual({
      kind: 'RANGE',
      estimate: 25,
      min: 20,
      max: 35,
    });
    expect(estimateWait({ ahead: 7, activeDoctors: 3, avgConsultMinutes: 5 })).toMatchObject({
      estimate: 12,
    });
  });

  it('no AVAILABLE/BUSY doctor → PAUSED (§7.8, E9)', () => {
    expect(estimateWait({ ahead: 3, activeDoctors: 0, avgConsultMinutes: 5 })).toEqual({
      kind: 'PAUSED',
    });
    expect(countActiveDoctors(['BREAK', 'OFF_DUTY'])).toBe(0);
    expect(countActiveDoctors(['AVAILABLE', 'BUSY', 'BREAK'])).toBe(2);
  });

  it('avg consult: default when no history, mean of the last 10, clamped 2–15', () => {
    expect(averageConsultMinutes([], 5)).toBe(5);
    expect(averageConsultMinutes([], 2)).toBe(2);
    expect(averageConsultMinutes([4, 6], 5)).toBe(5);
    expect(averageConsultMinutes([1, 1], 5)).toBe(2);
    expect(averageConsultMinutes([40], 5)).toBe(15);
    expect(averageConsultMinutes([...Array(10).fill(4), 100], 5)).toBe(4); // only last 10
  });

  it('round5', () => {
    expect([round5(24), round5(32.5), round5(2), round5(3)]).toEqual([25, 35, 0, 5]);
  });
});
