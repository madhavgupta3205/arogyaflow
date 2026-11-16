import type { DoctorStatus } from '../../models/enums.js';

// PRD §7.7 numbers. They are not Settings keys in §18, so they live here as
// named constants (approved Q4). Defaults for avgConsult DO come from Settings.
/** §7.7 "clamp 2–15 min" */
export const CONSULT_MINUTES_MIN = 2;
export const CONSULT_MINUTES_MAX = 15;
/** §7.7 "mean of last 10 consult durations" */
export const CONSULT_HISTORY_SIZE = 10;
/** §7.7 displayRange = [round5(estimate × 0.8), round5(estimate × 1.3)] */
export const RANGE_LOW_FACTOR = 0.8;
export const RANGE_HIGH_FACTOR = 1.3;
export const RANGE_ROUND_TO = 5;

export type WaitEstimate =
  | { kind: 'NEXT' }
  | { kind: 'PAUSED' }
  | { kind: 'RANGE'; estimate: number; min: number; max: number };

export function round5(x: number): number {
  return Math.round(x / RANGE_ROUND_TO) * RANGE_ROUND_TO;
}

/** §7.7 avgConsult: mean of the most recent durations (minutes), default when none, clamped. */
export function averageConsultMinutes(
  durations: readonly number[],
  defaultMinutes: number,
): number {
  const recent = durations.slice(0, CONSULT_HISTORY_SIZE);
  const mean =
    recent.length === 0 ? defaultMinutes : recent.reduce((a, b) => a + b, 0) / recent.length;
  return Math.min(CONSULT_MINUTES_MAX, Math.max(CONSULT_MINUTES_MIN, mean));
}

/** §7.7 activeDoctors: dept doctors AVAILABLE or BUSY. Zero means paused (§7.8, E9). */
export function countActiveDoctors(statuses: Iterable<DoctorStatus>): number {
  let n = 0;
  for (const s of statuses) if (s === 'AVAILABLE' || s === 'BUSY') n++;
  return n;
}

/**
 * §7.7 estimate. PAUSED when no doctor is AVAILABLE/BUSY (§7.8 "estimates show Paused");
 * "You are next" when nobody is ahead.
 */
export function estimateWait(input: {
  ahead: number;
  activeDoctors: number;
  avgConsultMinutes: number;
}): WaitEstimate {
  const { ahead, activeDoctors, avgConsultMinutes } = input;
  if (activeDoctors <= 0) return { kind: 'PAUSED' };
  if (ahead <= 0) return { kind: 'NEXT' };
  const estimate = Math.ceil((ahead * avgConsultMinutes) / activeDoctors);
  return {
    kind: 'RANGE',
    estimate,
    min: round5(estimate * RANGE_LOW_FACTOR),
    max: round5(estimate * RANGE_HIGH_FACTOR),
  };
}
