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
  // Case history (Prompt 12): under the visit key, so every event that refetches visits
  // (visit:changed, tests:changed, queue:changed) also rebuilds it.
  caseHistory: (id: string) => ['visit', id, 'case-history'] as const,
  // Public pages (Prompt 7): every §15 event in their rooms refetches them.
  public: ['public'] as const,
  publicVisit: (publicId: string) => ['public', 'visit', publicId] as const,
  tv: (depts: readonly string[]) => ['public', 'tv', depts.join(',')] as const,
  rules: ['public', 'rules'] as const,
  // Diagnostics Desk (Prompt 8): the worklist and today's completed list.
  diagnostics: ['diagnostics'] as const,
  worklist: ['diagnostics', 'worklist'] as const,
  completedToday: (category: string) => ['diagnostics', 'completed', category] as const,
  // Fusion (Prompt 10): the fused PNG of one visit, cached per run (a re-run is a new key,
  // so an older image can never show next to newer originals).
  fusionImages: ['fusion-image'] as const,
  fusionImagesOf: (visitId: string) => ['fusion-image', visitId] as const,
  fusionImage: (visitId: string, runId: string | null) => ['fusion-image', visitId, runId] as const,
  // Prompt 13: fairness stats (§20.2), audit (§20.1), demo status (§19, polled).
  stats: ['stats'] as const,
  statsFor: (dept: DeptCode | null) => ['stats', dept ?? 'all'] as const,
  audit: ['audit'] as const,
  demo: ['demo'] as const,
};

export const STAFF_EVENTS = [
  'queue:changed',
  'visit:called',
  'visit:changed',
  'roster:changed',
  'tests:changed',
  'fusion:changed',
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
      return [
        queue,
        qk.handoff,
        qk.search,
        qk.lookup,
        qk.roster,
        qk.visits,
        qk.public,
        qk.stats,
        qk.audit,
      ];
    case 'visit:changed':
    case 'tests:changed':
      // qk.roster: the Doctor View finds its active visit through the roster row (Prompt 6).
      return [
        qk.queues,
        qk.search,
        qk.lookup,
        qk.visits,
        qk.roster,
        qk.public,
        qk.stats,
        qk.audit,
        ...(event === 'tests:changed' ? [qk.diagnostics] : []),
      ];
    case 'roster:changed':
      return [qk.roster, queue, qk.public, qk.audit];
    case 'fusion:changed': {
      // §15 "Refetch viewer": the visit (status, metrics), the fused image, the
      // Diagnostics fusion list.
      const visitId = (payload as { visitId?: unknown } | null)?.visitId;
      return [
        qk.visits,
        qk.diagnostics,
        typeof visitId === 'string' ? qk.fusionImagesOf(visitId) : qk.fusionImages,
      ];
    }
  }
}

/**
 * Query keys to remove (not just mark stale) for one event: when a visit's fusion goes to
 * PENDING (or FAILED) its fused image is gone or being replaced, so the cached copy is
 * dropped and can't be shown again while the new run is in progress.
 */
export function keysToRemoveForEvent(event: StaffEvent, payload: unknown): (readonly unknown[])[] {
  if (event !== 'fusion:changed') return [];
  const p = payload as { visitId?: unknown; fusionStatus?: unknown } | null;
  if (p?.fusionStatus === 'READY') return [];
  return [typeof p?.visitId === 'string' ? qk.fusionImagesOf(p.visitId) : qk.fusionImages];
}

/** §15 rooms the Staff Desk joins. */
export function staffRooms(): string[] {
  return ['staff', ...DEPT_CODES.map((d) => `dept:${d}`)];
}

/** §15 rooms the Doctor View joins: its own dept and its own doctor room. */
export function doctorRooms(deptCode: DeptCode | null, doctorId: string | null): string[] {
  return [...(deptCode ? [`dept:${deptCode}`] : []), ...(doctorId ? [`doctor:${doctorId}`] : [])];
}

/** §15 rooms of the Patient page: its visit, plus its dept so "ahead" stays live (Prompt 7). */
export function patientRooms(publicId: string, deptCode: DeptCode | null): string[] {
  return [`visit:${publicId}`, ...(deptCode ? [`dept:${deptCode}`] : [])];
}

/** §15 rooms of the TV board: the depts it shows. */
export function tvRooms(depts: readonly DeptCode[]): string[] {
  return depts.map((d) => `dept:${d}`);
}

/** §15 room of the Diagnostics Desk. */
export function diagnosticsRooms(): string[] {
  return ['diagnostics'];
}
