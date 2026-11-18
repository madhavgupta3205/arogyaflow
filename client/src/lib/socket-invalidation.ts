// §15: the server emits small "something changed" events; the client refetches.
// Maps each event to the TanStack Query keys it makes stale. Pure.
import { DEPT_CODES, type DeptCode } from './domain';

export const qk = {
  me: ['me'] as const,
  departments: ['departments'] as const,
  rooms: ['rooms'] as const,
  doctors: ['doctors'] as const,
  settings: ['settings'] as const,
  catalogue: ['catalogue'] as const,
  queue: (dept: DeptCode) => ['queue', dept] as const,
  queues: ['queue'] as const,
  roster: ['roster'] as const,
  handoff: ['handoff'] as const,
  search: ['search'] as const,
  lookup: ['lookup'] as const,
  visit: (id: string) => ['visit', id] as const,
  visits: ['visit'] as const,
};

export const STAFF_EVENTS = [
  'queue:changed',
  'visit:called',
  'visit:changed',
  'roster:changed',
  'tests:changed',
] as const;
export type StaffEvent = (typeof STAFF_EVENTS)[number];

function deptOf(payload: unknown): DeptCode | null {
  const d = (payload as { dept?: unknown } | null)?.dept;
  return typeof d === 'string' && (DEPT_CODES as readonly string[]).includes(d)
    ? (d as DeptCode)
    : null;
}

/** Query keys to invalidate for one event (prefix match). */
export function keysForEvent(event: StaffEvent, payload: unknown): (readonly unknown[])[] {
  const dept = deptOf(payload);
  const queue = dept ? qk.queue(dept) : qk.queues;
  switch (event) {
    case 'queue:changed':
    case 'visit:called':
      return [queue, qk.handoff, qk.search, qk.lookup, qk.roster, qk.visits];
    case 'visit:changed':
    case 'tests:changed':
      // qk.roster: the Doctor View finds its active visit through the roster row (Prompt 6).
      return [qk.queues, qk.search, qk.lookup, qk.visits, qk.roster];
    case 'roster:changed':
      return [qk.roster, queue];
  }
}

/** §15 rooms the Staff Desk joins. */
export function staffRooms(): string[] {
  return ['staff', ...DEPT_CODES.map((d) => `dept:${d}`)];
}

/** §15 rooms the Doctor View joins: its own dept and its own doctor room. */
export function doctorRooms(deptCode: DeptCode | null, doctorId: string | null): string[] {
  return [...(deptCode ? [`dept:${deptCode}`] : []), ...(doctorId ? [`doctor:${doctorId}`] : [])];
}
