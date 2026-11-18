// TanStack Query hooks for the §17 routes used by Login and the Staff Desk.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Band, DeptCode, DoctorStatus } from '@/lib/domain';
import { isUnauthorized, LIVE_LIST, LIVE_SEARCH, SESSION_RETRY_MS } from '@/lib/live-query';
import { qk } from '@/lib/socket-invalidation';
import type { TriageInputBody } from '@/lib/registration';
import { apiFetch } from './client';
import type {
  CatalogueTest,
  Department,
  HandoffItem,
  LookupResponse,
  QueueView,
  RegisterBody,
  Room,
  RosterRow,
  SearchResult,
  Settings,
  Slip,
  TriageResult,
  User,
  Visit,
  VisitDetail,
} from './types';

const STATIC = { staleTime: 5 * 60_000 } as const;
const LIVE = LIVE_LIST;

export function login(email: string, password: string) {
  return apiFetch<{ token: string; user: User }>('/auth/login', {
    method: 'POST',
    body: { email, password },
    auth: false,
  });
}

export function useMe(enabled: boolean) {
  return useQuery({
    queryKey: qk.me,
    queryFn: () => apiFetch<{ user: User }>('/auth/me').then((r) => r.user),
    enabled,
    retry: false,
    staleTime: Infinity,
    // A 401 signs out (api/client); any other failure keeps checking in the background.
    refetchInterval: (query) =>
      query.state.status === 'error' && !isUnauthorized(query.state.error)
        ? SESSION_RETRY_MS
        : false,
  });
}

export function useDepartments() {
  return useQuery({
    queryKey: qk.departments,
    queryFn: () =>
      apiFetch<{ departments: Department[] }>('/departments').then((r) => r.departments),
    ...STATIC,
  });
}

export function useRooms() {
  return useQuery({
    queryKey: qk.rooms,
    queryFn: () => apiFetch<{ rooms: Room[] }>('/rooms').then((r) => r.rooms),
    ...STATIC,
  });
}

export function useSettings() {
  return useQuery({
    queryKey: qk.settings,
    queryFn: () => apiFetch<{ settings: Settings }>('/settings').then((r) => r.settings),
    ...STATIC,
  });
}

export function useCatalogue() {
  return useQuery({
    queryKey: qk.catalogue,
    queryFn: () => apiFetch<{ tests: CatalogueTest[] }>('/tests/catalogue').then((r) => r.tests),
    ...STATIC,
  });
}

export function usePatientLookup(phone: string | null) {
  return useQuery({
    queryKey: [...qk.lookup, phone],
    queryFn: ({ signal }) =>
      apiFetch<LookupResponse>(`/patients/lookup?phone=${encodeURIComponent(phone ?? '')}`, {
        signal,
      }),
    enabled: phone !== null,
    retry: 1,
  });
}

export function useQueue(dept: DeptCode, enabled = true) {
  return useQuery({
    queryKey: qk.queue(dept),
    queryFn: () => apiFetch<QueueView>(`/queues/${dept}`),
    enabled,
    ...LIVE,
  });
}

export function useRoster() {
  return useQuery({
    queryKey: qk.roster,
    queryFn: () => apiFetch<{ roster: RosterRow[] }>('/roster/today').then((r) => r.roster),
    ...LIVE,
  });
}

export function useHandoff() {
  return useQuery({
    queryKey: qk.handoff,
    queryFn: () =>
      apiFetch<{ items: HandoffItem[] }>('/visits/emergency/today').then((r) => r.items),
    ...LIVE,
  });
}

export function useVisitSearch(q: string | null) {
  return useQuery({
    queryKey: [...qk.search, q],
    queryFn: () =>
      apiFetch<{ results: SearchResult[] }>(`/visits/search?q=${encodeURIComponent(q ?? '')}`).then(
        (r) => r.results,
      ),
    enabled: q !== null,
    placeholderData: keepPreviousData,
    ...LIVE_SEARCH,
  });
}

export function useVisitDetail(id: string | null) {
  return useQuery({
    queryKey: qk.visit(id ?? ''),
    queryFn: () => apiFetch<VisitDetail>(`/visits/${id}`),
    enabled: id !== null,
  });
}

export function useTriagePreview() {
  return useMutation({
    mutationFn: (body: TriageInputBody) =>
      apiFetch<TriageResult>('/triage/preview', { method: 'POST', body }),
  });
}

/** Invalidate the lists a registration-type action changes (sockets also do this). */
function useInvalidateLists() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: qk.queues });
    void qc.invalidateQueries({ queryKey: qk.handoff });
    void qc.invalidateQueries({ queryKey: qk.search });
    void qc.invalidateQueries({ queryKey: qk.lookup });
  };
}

export function useRegisterVisit() {
  const invalidate = useInvalidateLists();
  return useMutation({
    mutationFn: (body: RegisterBody) =>
      apiFetch<{ visit: Visit; slip: Slip }>('/visits', { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useEmergencyHandoff() {
  const invalidate = useInvalidateLists();
  return useMutation({
    mutationFn: (body: Omit<RegisterBody, 'finalBand' | 'followUp'>) =>
      apiFetch<{ visit: Visit }>('/visits/emergency', {
        method: 'POST',
        body: {
          patient: body.patient,
          deptCode: body.deptCode,
          triageInput: body.triageInput,
          triageResult: body.triageResult,
        },
      }),
    onSuccess: invalidate,
  });
}

export function useChangeBand() {
  const invalidate = useInvalidateLists();
  return useMutation({
    mutationFn: (v: { id: string; band: Band; reason: string }) =>
      apiFetch<{ visit: Visit }>(`/visits/${v.id}/band`, {
        method: 'POST',
        body: { band: v.band, reason: v.reason },
      }),
    onSuccess: invalidate,
  });
}

export function useRejoin() {
  const invalidate = useInvalidateLists();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ visit: Visit }>(`/visits/${id}/rejoin`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

export function useCheckIn() {
  const invalidate = useInvalidateLists();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ visit: Visit; slip: Slip }>(`/visits/${id}/check-in`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

export function useRosterPatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; roomCode?: string; status?: DoctorStatus }) =>
      apiFetch<{ roster: RosterRow }>(`/roster/${v.id}`, {
        method: 'PATCH',
        body: {
          ...(v.roomCode ? { roomCode: v.roomCode } : {}),
          ...(v.status ? { status: v.status } : {}),
        },
      }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.roster });
      void qc.invalidateQueries({ queryKey: qk.queues });
    },
  });
}
