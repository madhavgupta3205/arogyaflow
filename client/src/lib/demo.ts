// §19 Demo page helpers (pure): mix validation and the driver wording.
import type { DemoConfig, DemoDriver, DemoStatus } from '@/api/types';

export type MixError = 'sum' | 'range';

/** A mix is valid when every share is 0–100 and they add up to 100 (a 0% dept is fine). */
export function mixError(mix: Record<string, number>): MixError | null {
  const values = Object.values(mix);
  if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) return 'range';
  const sum = values.reduce((a, b) => a + b, 0);
  return Math.abs(sum - 100) < 0.001 ? null : 'sum';
}

export function mixTotal(mix: Record<string, number>): number {
  return Object.values(mix).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
}

export interface ConfigErrors {
  arrivalIntervalSec?: 'range';
  redFlagPct?: 'range';
  bandMix?: MixError;
  deptMix?: MixError;
}

/** Same limits as the server's zod schema (5–600 s, 0–100%). */
export function configErrors(c: DemoConfig): ConfigErrors {
  const e: ConfigErrors = {};
  if (
    !Number.isInteger(c.arrivalIntervalSec) ||
    c.arrivalIntervalSec < 5 ||
    c.arrivalIntervalSec > 600
  ) {
    e.arrivalIntervalSec = 'range';
  }
  if (!Number.isFinite(c.redFlagPct) || c.redFlagPct < 0 || c.redFlagPct > 100)
    e.redFlagPct = 'range';
  const b = mixError(c.bandMix);
  if (b) e.bandMix = b;
  const d = mixError(c.deptMix);
  if (d) e.deptMix = d;
  return e;
}

export const hasErrors = (e: ConfigErrors) => Object.keys(e).length > 0;

/** Departments set to 0% (kept free for live patients). */
export function freeDepts(c: Pick<DemoConfig, 'deptMix'>): (keyof DemoConfig['deptMix'])[] {
  return (Object.keys(c.deptMix) as (keyof DemoConfig['deptMix'])[]).filter(
    (d) => c.deptMix[d] === 0,
  );
}

/** Sort order for the doctors table: humans first, then by dept and name. */
export function sortDoctors(rows: DemoStatus['doctors']): DemoStatus['doctors'] {
  const rank: Record<DemoDriver, number> = { HUMAN: 0, BOT: 1, NOT_ACTING: 2, NO_BOTS: 3 };
  return [...rows].sort(
    (a, b) =>
      rank[a.driver] - rank[b.driver] ||
      a.dept.localeCompare(b.dept) ||
      a.name.localeCompare(b.name),
  );
}

/** Simulated visits still in the OPD (not completed). */
export function activeSimulated(s: Pick<DemoStatus, 'simulated'>): number {
  const b = s.simulated.byStatus;
  return Object.entries(b).reduce((a, [k, n]) => a + (k === 'COMPLETED' ? 0 : (n ?? 0)), 0);
}
