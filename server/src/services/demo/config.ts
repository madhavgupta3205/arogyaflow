// PRD §19.2 controls (runtime config from the Demo page, kept in memory) and the bot
// timings §19.2 gives in prose. §18 doesn't list these, so they are named constants
// here (approved Q6), like the §7.7 numbers in estimateWait.ts.
import { z } from 'zod';

const share = z.number().min(0).max(100);
const sums100 = (v: Record<string, number>) =>
  Math.abs(Object.values(v).reduce((a, b) => a + b, 0) - 100) < 0.001;

export const demoConfigSchema = z.object({
  /** New simulated patient every N seconds. */
  arrivalIntervalSec: z.number().int().min(5).max(600).default(20),
  /** Shares of non-red-flag arrivals; must add up to 100. */
  bandMix: z
    .object({ URGENT: share, PRIORITY: share, ROUTINE: share })
    .refine(sums100, { message: 'Band mix must add up to 100%' })
    .default({ URGENT: 15, PRIORITY: 35, ROUTINE: 50 }),
  /** Share of arrivals that use a red-flag template (on top of the band mix). */
  redFlagPct: share.default(3),
  /**
   * Must add up to 100; a dept may be 0% (kept free for live patients, Prompt 13).
   * Preload and arrivals both follow it.
   */
  deptMix: z
    .object({ M: share, O: share, N: share })
    .refine(sums100, { message: 'Department mix must add up to 100%' })
    .default({ M: 50, O: 25, N: 25 }),
  /** Calls the LLM for each simulated patient (§8.7); off = rules only. */
  realTriage: z.boolean().default(true),
  autoDoctors: z.boolean().default(true),
  autoTechnician: z.boolean().default(true),
  autoCheckIn: z.boolean().default(true),
});
export type DemoConfig = z.infer<typeof demoConfigSchema>;
export const DEFAULT_DEMO_CONFIG: DemoConfig = demoConfigSchema.parse({});

/** §19.2 Preload morning: ~40 waiting patients, arrivals over the last 0–100 min. */
export const PRELOAD_COUNT = 40;
export const PRELOAD_SPREAD_MIN = 100;

/** Bot doctors (§19.2): call → start, start → complete, and the two rates. */
export const CALL_TO_START_SEC: readonly [number, number] = [3, 8];
export const CONSULT_SEC: readonly [number, number] = [30, 90];
export const ORDER_TESTS_RATE = 0.1;
export const NOT_HERE_RATE = 0.05;
/** Auto-technician: completes an order 60–120 s after it was placed. */
export const TECH_SEC: readonly [number, number] = [60, 120];
/** Auto check-in: 30–60 s after the visit became REPORTS_READY. */
export const CHECKIN_SEC: readonly [number, number] = [30, 60];
/** Share of arrivals who are earlier simulated patients coming back (§8A.10 history). */
export const RETURNING_RATE = 0.15;
/** Engine tick. */
export const TICK_MS = 1000;
/** Errors kept for the Demo page. */
export const MAX_ERRORS = 20;

/** Tests the bots order per dept (§19.2 "10% order tests"); N uses the fusion pair. */
export const BOT_TESTS = {
  M: ['CBC', 'SUGAR'],
  O: ['XRAY'],
  N: ['MRI', 'PET'],
} as const;
/** Neurology without the dataset (no fusion images on this machine). */
export const BOT_TESTS_N_NO_DATASET = ['CT'] as const;
