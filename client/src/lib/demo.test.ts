import { describe, expect, it } from 'vitest';
import type { DemoConfig, DemoStatus } from '@/api/types';
import en from '@/i18n/en.json';
import { activeSimulated, configErrors, freeDepts, mixError, mixTotal, sortDoctors } from './demo';

const base: DemoConfig = {
  arrivalIntervalSec: 20,
  bandMix: { URGENT: 15, PRIORITY: 35, ROUTINE: 50 },
  redFlagPct: 3,
  deptMix: { M: 50, O: 25, N: 25 },
  realTriage: true,
  autoDoctors: true,
  autoTechnician: true,
  autoCheckIn: true,
};

describe('demo config checks (same limits as the server)', () => {
  it('defaults are valid', () => {
    expect(configErrors(base)).toEqual({});
  });
  it('a department may be 0% (kept free for live patients)', () => {
    const c = { ...base, deptMix: { M: 0, O: 50, N: 50 } };
    expect(configErrors(c)).toEqual({});
    expect(freeDepts(c)).toEqual(['M']);
  });
  it('mixes must add up to 100 and stay in 0–100', () => {
    expect(mixError({ a: 50, b: 40 })).toBe('sum');
    expect(mixError({ a: 110, b: -10 })).toBe('range');
    expect(mixError({ a: Number.NaN, b: 100 })).toBe('range');
    expect(mixTotal({ a: 50, b: Number.NaN })).toBe(50);
    expect(configErrors({ ...base, deptMix: { M: 50, O: 25, N: 20 } })).toEqual({ deptMix: 'sum' });
  });
  it('arrival interval 5–600 s, whole seconds; red flag 0–100%', () => {
    expect(configErrors({ ...base, arrivalIntervalSec: 4 })).toEqual({
      arrivalIntervalSec: 'range',
    });
    expect(configErrors({ ...base, arrivalIntervalSec: 2.5 })).toEqual({
      arrivalIntervalSec: 'range',
    });
    expect(configErrors({ ...base, redFlagPct: 101 })).toEqual({ redFlagPct: 'range' });
  });
  it('the Demo page hint is the agreed wording', () => {
    expect(en.staff.demo.deptHint).toBe(
      'Set a department to 0% to keep it free for live patients.',
    );
  });
});

describe('status helpers', () => {
  const doc = (
    name: string,
    dept: 'M' | 'O' | 'N',
    driver: DemoStatus['doctors'][number]['driver'],
  ) => ({
    doctorId: name,
    name,
    dept,
    roomCode: '101',
    status: 'AVAILABLE' as const,
    token: null,
    patientSimulated: null,
    driver,
  });
  it('humans first, then by dept and name', () => {
    const rows = sortDoctors([doc('B', 'N', 'BOT'), doc('A', 'M', 'BOT'), doc('Z', 'O', 'HUMAN')]);
    expect(rows.map((r) => r.name)).toEqual(['Z', 'A', 'B']);
  });
  it('active = every simulated visit not completed', () => {
    expect(
      activeSimulated({
        simulated: { patients: 9, visits: 9, byStatus: { WAITING: 4, CALLED: 1, COMPLETED: 4 } },
      }),
    ).toBe(5);
  });
});
