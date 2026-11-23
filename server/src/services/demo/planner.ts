// PRD §19.2 bot decisions (pure). The engine loads a snapshot, asks these functions
// what is due at `now`, and runs the actions through the normal services.
// Every duration and choice comes from `hashUnit(visit/order id + salt)`, so a decision
// is the same on every tick, after a restart, and when a bot takes over from a human.
import type { DeptCode, DoctorStatus, Lane } from '../../models/enums.js';
import {
  CALL_TO_START_SEC,
  CHECKIN_SEC,
  CONSULT_SEC,
  NOT_HERE_RATE,
  ORDER_TESTS_RATE,
  TECH_SEC,
} from './config.js';
import { between, hashUnit } from './rng.js';

const SEC = 1000;

export interface ActivePatient {
  visitId: string;
  status: 'CALLED' | 'IN_CONSULT';
  lane: Lane;
  calledAt: Date;
  consultStartAt?: Date | null;
  isSimulated: boolean;
}

export interface DoctorSnapshot {
  doctorId: string;
  dept: DeptCode;
  /** Today's roster status. */
  status: DoctorStatus;
  /** The Doctor View is open (socket/presence.ts): the bot leaves this doctor alone. */
  humanDriven: boolean;
  active: ActivePatient | null;
}

export type DoctorAction =
  | { kind: 'callNext' }
  | { kind: 'start'; visitId: string }
  | { kind: 'notHere'; visitId: string }
  | { kind: 'complete'; visitId: string }
  | { kind: 'orderTests'; visitId: string };

/** When the CALLED patient is started (or marked not here). */
export function startDueAt(p: Pick<ActivePatient, 'visitId' | 'calledAt'>): Date {
  const u = hashUnit(`${p.visitId}:start:${p.calledAt.getTime()}`);
  return new Date(p.calledAt.getTime() + between(u, CALL_TO_START_SEC) * SEC);
}

/** §19.2 rates; tests may pass others (e.g. 1 to force a full test → review cycle). */
export interface BotRates {
  orderTests: number;
  notHere: number;
}
export const DEFAULT_RATES: BotRates = { orderTests: ORDER_TESTS_RATE, notHere: NOT_HERE_RATE };

/** 5% of calls end in "not here" (decided per call, so a re-call draws again). */
export function isNotHere(
  p: Pick<ActivePatient, 'visitId' | 'calledAt'>,
  rate: number = DEFAULT_RATES.notHere,
): boolean {
  return hashUnit(`${p.visitId}:nothere:${p.calledAt.getTime()}`) < rate;
}

/** When the consult ends: 30–90 s after it started. */
export function consultDueAt(visitId: string, consultStartAt: Date): Date {
  const u = hashUnit(`${visitId}:consult:${consultStartAt.getTime()}`);
  return new Date(consultStartAt.getTime() + between(u, CONSULT_SEC) * SEC);
}

/** 10% of first consults order tests (reviews are completed). */
export function ordersTests(
  visitId: string,
  lane: Lane,
  rate: number = DEFAULT_RATES.orderTests,
): boolean {
  return lane === 'NEW' && hashUnit(`${visitId}:tests`) < rate;
}

/**
 * One bot step for a doctor, or null. Bots never act for a human-driven doctor, never
 * on a real patient (a human called them), and only call when AVAILABLE.
 */
export function planDoctor(
  d: DoctorSnapshot,
  now: Date,
  rates: BotRates = DEFAULT_RATES,
): DoctorAction | null {
  if (d.humanDriven) return null;
  const p = d.active;
  if (!p) return d.status === 'AVAILABLE' ? { kind: 'callNext' } : null;
  if (!p.isSimulated) return null;
  if (p.status === 'CALLED') {
    if (now < startDueAt(p)) return null;
    return isNotHere(p, rates.notHere)
      ? { kind: 'notHere', visitId: p.visitId }
      : { kind: 'start', visitId: p.visitId };
  }
  if (!p.consultStartAt || now < consultDueAt(p.visitId, p.consultStartAt)) return null;
  return ordersTests(p.visitId, p.lane, rates.orderTests)
    ? { kind: 'orderTests', visitId: p.visitId }
    : { kind: 'complete', visitId: p.visitId };
}

/** Auto-technician: simulated ORDERED tests 60–120 s after they were ordered. */
export function techDueAt(orderId: string, orderedAt: Date): Date {
  return new Date(orderedAt.getTime() + between(hashUnit(`${orderId}:tech`), TECH_SEC) * SEC);
}
export function planTechnician(
  orders: readonly { orderId: string; orderedAt: Date }[],
  now: Date,
): string[] {
  return orders.filter((o) => now >= techDueAt(o.orderId, o.orderedAt)).map((o) => o.orderId);
}

/** Auto check-in: REPORTS_READY simulated visits 30–60 s after they became ready. */
export function checkInDueAt(visitId: string, readyAt: Date): Date {
  return new Date(readyAt.getTime() + between(hashUnit(`${visitId}:checkin`), CHECKIN_SEC) * SEC);
}
export function planCheckIn(
  visits: readonly { visitId: string; readyAt: Date }[],
  now: Date,
): string[] {
  return visits.filter((v) => now >= checkInDueAt(v.visitId, v.readyAt)).map((v) => v.visitId);
}
