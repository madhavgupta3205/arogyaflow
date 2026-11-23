import { describe, expect, it } from 'vitest';
import {
  CALL_TO_START_SEC,
  CONSULT_SEC,
  NOT_HERE_RATE,
  ORDER_TESTS_RATE,
  TECH_SEC,
  CHECKIN_SEC,
} from './config.js';
import {
  checkInDueAt,
  consultDueAt,
  isNotHere,
  ordersTests,
  planCheckIn,
  planDoctor,
  planTechnician,
  startDueAt,
  techDueAt,
  type DoctorSnapshot,
} from './planner.js';

const t0 = new Date('2026-11-16T05:00:00Z');
const sec = (s: number) => new Date(t0.getTime() + s * 1000);
const doc = (o: Partial<DoctorSnapshot> = {}): DoctorSnapshot => ({
  doctorId: 'd1',
  dept: 'M',
  status: 'AVAILABLE',
  humanDriven: false,
  active: null,
  ...o,
});
const ids = Array.from({ length: 4000 }, (_, i) => `visit${i}`);

describe('planDoctor (§19.2 auto-doctors)', () => {
  it('free and AVAILABLE → call next; BREAK / OFF_DUTY → nothing', () => {
    expect(planDoctor(doc(), t0)).toEqual({ kind: 'callNext' });
    expect(planDoctor(doc({ status: 'BREAK' }), t0)).toBeNull();
    expect(planDoctor(doc({ status: 'OFF_DUTY' }), t0)).toBeNull();
  });

  it('never acts for a human-driven doctor, or on a real patient', () => {
    expect(planDoctor(doc({ humanDriven: true }), t0)).toBeNull();
    const real = {
      visitId: 'v',
      status: 'CALLED' as const,
      lane: 'NEW' as const,
      calledAt: t0,
      isSimulated: false,
    };
    expect(planDoctor(doc({ status: 'BUSY', active: real }), sec(3600))).toBeNull();
  });

  it('CALLED → start (or not here) 3–8 s after the call', () => {
    const p = {
      visitId: 'visit1',
      status: 'CALLED' as const,
      lane: 'NEW' as const,
      calledAt: t0,
      isSimulated: true,
    };
    const due = startDueAt(p);
    expect(due.getTime() - t0.getTime()).toBeGreaterThanOrEqual(CALL_TO_START_SEC[0] * 1000);
    expect(due.getTime() - t0.getTime()).toBeLessThanOrEqual(CALL_TO_START_SEC[1] * 1000);
    expect(planDoctor(doc({ status: 'BUSY', active: p }), new Date(due.getTime() - 1))).toBeNull();
    expect(planDoctor(doc({ status: 'BUSY', active: p }), due)?.kind).toMatch(/start|notHere/);
  });

  it('IN_CONSULT → complete or order tests 30–90 s after the start; reviews always complete', () => {
    for (const id of ids.slice(0, 200)) {
      const d = consultDueAt(id, t0).getTime() - t0.getTime();
      expect(d).toBeGreaterThanOrEqual(CONSULT_SEC[0] * 1000);
      expect(d).toBeLessThanOrEqual(CONSULT_SEC[1] * 1000);
    }
    const p = {
      visitId: 'visit2',
      status: 'IN_CONSULT' as const,
      lane: 'REVIEW' as const,
      calledAt: t0,
      consultStartAt: t0,
      isSimulated: true,
    };
    const due = consultDueAt('visit2', t0);
    expect(planDoctor(doc({ status: 'BUSY', active: p }), new Date(due.getTime() - 1))).toBeNull();
    expect(planDoctor(doc({ status: 'BUSY', active: p }), due)).toEqual({
      kind: 'complete',
      visitId: 'visit2',
    });
    expect(ids.some((id) => ordersTests(id, 'REVIEW'))).toBe(false);
  });

  it('about 10% of first consults order tests and 5% of calls end "not here"', () => {
    const tests = ids.filter((id) => ordersTests(id, 'NEW')).length / ids.length;
    const notHere =
      ids.filter((id) => isNotHere({ visitId: id, calledAt: t0 })).length / ids.length;
    expect(Math.abs(tests - ORDER_TESTS_RATE)).toBeLessThan(0.015);
    expect(Math.abs(notHere - NOT_HERE_RATE)).toBeLessThan(0.012);
  });

  it('decisions are stable across ticks; a re-call draws "not here" again', () => {
    expect(isNotHere({ visitId: 'visit7', calledAt: t0 })).toBe(
      isNotHere({ visitId: 'visit7', calledAt: t0 }),
    );
    const differs = ids
      .slice(0, 500)
      .some(
        (id) =>
          isNotHere({ visitId: id, calledAt: t0 }) !==
          isNotHere({ visitId: id, calledAt: sec(600) }),
      );
    expect(differs).toBe(true);
  });
});

describe('planTechnician / planCheckIn', () => {
  it('orders complete 60–120 s after ordering', () => {
    const d = techDueAt('o1', t0).getTime() - t0.getTime();
    expect(d).toBeGreaterThanOrEqual(TECH_SEC[0] * 1000);
    expect(d).toBeLessThanOrEqual(TECH_SEC[1] * 1000);
    expect(planTechnician([{ orderId: 'o1', orderedAt: t0 }], sec(59))).toEqual([]);
    expect(planTechnician([{ orderId: 'o1', orderedAt: t0 }], sec(120))).toEqual(['o1']);
  });
  it('reports-ready visits check in 30–60 s later', () => {
    const d = checkInDueAt('v1', t0).getTime() - t0.getTime();
    expect(d).toBeGreaterThanOrEqual(CHECKIN_SEC[0] * 1000);
    expect(d).toBeLessThanOrEqual(CHECKIN_SEC[1] * 1000);
    expect(planCheckIn([{ visitId: 'v1', readyAt: t0 }], sec(29))).toEqual([]);
    expect(planCheckIn([{ visitId: 'v1', readyAt: t0 }], sec(60))).toEqual(['v1']);
  });
});
