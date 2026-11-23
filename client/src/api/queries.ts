// TanStack Query hooks for the §17 routes used by Login and the Staff Desk.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Band, DeptCode, DoctorStatus, Lane } from '@/lib/domain';
import { isUnauthorized, LIVE_LIST, LIVE_SEARCH, SESSION_RETRY_MS } from '@/lib/live-query';
import { qk } from '@/lib/socket-invalidation';
import { clockOffsetMs } from '@/lib/tv';
import type { TriageInputBody } from '@/lib/registration';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { ApiError, apiFetch, errorMessage } from './client';
import type {
  CaseHistoryResponse,
  CatalogueTest,
  CompletedTodayItem,
  TestCategory,
  TestOrder,
  WorklistItem,
  Department,
  Doctor,
  HandoffItem,
  PublicRedirect,
  PublicRule,
  PublicVisitCard,
  TvBoard,
  LookupResponse,
  QueueView,
  RegisterBody,
  Room,
  RosterRow,
  SearchResult,
  Settings,
  Slip,
  TriagePreview,
  User,
  Visit,
  VisitDetail,
  VisitNotes,
  AuditPage,
  DemoConfig,
  DemoResetResult,
  DemoStatus,
  TodayStats,
} from './types';
import { auditSearch, type AuditQuery } from '@/lib/audit';
import { isOrderDrawerOpen } from '@/lib/open-order-drawers';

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

export function useDoctors() {
  return useQuery({
    queryKey: qk.doctors,
    queryFn: () => apiFetch<{ doctors: Doctor[] }>('/doctors').then((r) => r.doctors),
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

export function useVisitDetail(id: string | null, opts: { live?: boolean } = {}) {
  return useQuery({
    queryKey: qk.visit(id ?? ''),
    queryFn: () => apiFetch<VisitDetail>(`/visits/${id}`),
    enabled: id !== null,
    // The Doctor View's active patient is a live view (§15 refetch + safety interval).
    ...(opts.live ? LIVE : {}),
  });
}

/** §8A case history card (DOCTOR). Facts are built per request, so a refetch is current. */
export function useCaseHistory(visitId: string) {
  return useQuery({
    queryKey: qk.caseHistory(visitId),
    queryFn: () => apiFetch<CaseHistoryResponse>(`/visits/${visitId}/summary`),
  });
}

export function useTriagePreview() {
  return useMutation({
    mutationFn: (body: TriageInputBody) =>
      apiFetch<TriagePreview>('/triage/preview', { method: 'POST', body }),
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
          ...(body.previewToken ? { previewToken: body.previewToken } : {}),
        },
      }),
    onSuccess: invalidate,
  });
}

export function useChangeBand() {
  const qc = useQueryClient();
  const invalidate = useInvalidateLists();
  return useMutation({
    mutationFn: (v: { id: string; band: Band; reason: string }) =>
      apiFetch<{ visit: Visit }>(`/visits/${v.id}/band`, {
        method: 'POST',
        body: { band: v.band, reason: v.reason },
      }),
    onSuccess: () => {
      invalidate();
      // The Doctor View shows the band on the open visit (Prompt 6).
      void qc.invalidateQueries({ queryKey: qk.visits });
    },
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

// ---- Doctor View (§11.3, §17.4–17.5) ----

/** Invalidate what a doctor action changes (sockets also do this). */
function useInvalidateDoctor() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: qk.queues });
    void qc.invalidateQueries({ queryKey: qk.roster });
    void qc.invalidateQueries({ queryKey: qk.visits });
  };
}

export type CallNextResult = { visit: Visit; lane: Lane } | { empty: true; message?: string };

export function useCallNext() {
  const invalidate = useInvalidateDoctor();
  return useMutation({
    mutationFn: () => apiFetch<CallNextResult>('/queues/next', { method: 'POST' }),
    onSettled: invalidate,
  });
}

export function useCallSpecific() {
  const invalidate = useInvalidateDoctor();
  return useMutation({
    mutationFn: (v: { id: string; reason: string }) =>
      apiFetch<{ visit: Visit }>(`/visits/${v.id}/call`, {
        method: 'POST',
        body: { reason: v.reason },
      }),
    onSettled: invalidate,
  });
}

/** POST /visits/:id/{start|not-here} — body-less doctor transitions (T4, T5, T14). */
export function useVisitAction(action: 'start' | 'not-here') {
  const invalidate = useInvalidateDoctor();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ visit: Visit }>(`/visits/${id}/${action}`, { method: 'POST' }),
    onSettled: invalidate,
  });
}

export function useCompleteVisit() {
  const invalidate = useInvalidateDoctor();
  return useMutation({
    mutationFn: (v: { id: string } & VisitNotes) =>
      apiFetch<{ visit: Visit }>(`/visits/${v.id}/complete`, {
        method: 'POST',
        body: notesBody(v),
      }),
    onSettled: invalidate,
  });
}

export function useOrderTests() {
  const invalidate = useInvalidateDoctor();
  return useMutation({
    // §17 addition (Prompt 6 review): also saves the consult/review fields typed on screen.
    mutationFn: (v: { id: string; tests: { testKey: string; note?: string }[] } & VisitNotes) =>
      apiFetch<{ visit: Visit }>(`/visits/${v.id}/order-tests`, {
        method: 'POST',
        body: { tests: v.tests, ...notesBody(v) },
      }),
    onSettled: invalidate,
  });
}

export function useRefer() {
  const invalidate = useInvalidateDoctor();
  return useMutation({
    mutationFn: (
      v: { id: string; targetDept: DeptCode; note: string; band: Band } & { screen: VisitNotes },
    ) =>
      apiFetch<{ visit: Visit }>(`/visits/${v.id}/refer`, {
        method: 'POST',
        body: { targetDept: v.targetDept, note: v.note, band: v.band, ...notesBody(v.screen) },
      }),
    onSettled: invalidate,
  });
}

/** Only the non-blank note fields (the server trims and drops empties too). */
function notesBody(v: VisitNotes): VisitNotes {
  const out: VisitNotes = {};
  for (const k of ['chiefComplaint', 'notes', 'advice'] as const) {
    const text = v[k]?.trim();
    if (text) out[k] = text;
  }
  return out;
}

// ---- §17.9 public routes (no auth) ----

const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/** Public pages: retry twice, then show the error and keep retrying every 5 s; a 404 stops. */
const PUBLIC_LIVE = {
  retry: (count: number, err: unknown) => !isNotFound(err) && count < 2,
  retryDelay: 2000,
  refetchInterval: (query: { state: { status: string; error: unknown } }) =>
    query.state.status === 'error' ? (isNotFound(query.state.error) ? false : 5000) : 60_000,
} as const;

/** §11.5 status card, or `{ redirectTo }` after a referral (E26). */
export function usePublicVisit(publicId: string) {
  return useQuery({
    queryKey: qk.publicVisit(publicId),
    queryFn: () =>
      apiFetch<PublicVisitCard | PublicRedirect>(`/public/visit/${encodeURIComponent(publicId)}`, {
        auth: false,
      }),
    ...PUBLIC_LIVE,
  });
}

/** The TV board plus how far the server clock is ahead of this screen's clock. */
export type TvBoardData = TvBoard & { clockOffsetMs: number };

/** §11.6 TV board for the given depts. */
export function useTvBoard(depts: readonly DeptCode[]) {
  return useQuery({
    queryKey: qk.tv(depts),
    queryFn: async (): Promise<TvBoardData> => {
      const sentAt = Date.now();
      let date: string | null = null;
      const board = await apiFetch<TvBoard>(`/public/tv?dept=${depts.join(',')}`, {
        auth: false,
        onResponse: (res) => {
          date = res.headers.get('Date');
        },
      });
      return { ...board, clockOffsetMs: clockOffsetMs(date, sentAt, Date.now()) };
    },
    ...PUBLIC_LIVE,
  });
}

/** §13 F6 rules of the queue (EN + HI). */
export function usePublicRules() {
  return useQuery({
    queryKey: qk.rules,
    queryFn: () =>
      apiFetch<{ rules: PublicRule[] }>('/public/rules', { auth: false }).then((r) => r.rules),
    ...PUBLIC_LIVE,
    refetchInterval: (query: { state: { status: string } }) =>
      query.state.status === 'error' ? 5000 : false,
  });
}

// §17.7 Diagnostics Desk (Prompt 8). The whole worklist is fetched once; tabs, the
// test-type filter and the token search are derived on the client (lib/diagnostics.ts).
export function useWorklist() {
  return useQuery({
    queryKey: qk.worklist,
    queryFn: () => apiFetch<{ items: WorklistItem[] }>('/tests/worklist').then((r) => r.items),
    ...LIVE,
  });
}

/** §17 addition (Prompt 8): today's completed orders for one category. */
export function useCompletedToday(category: TestCategory) {
  return useQuery({
    queryKey: qk.completedToday(category),
    queryFn: () =>
      apiFetch<{ items: CompletedTodayItem[] }>(`/tests/completed-today?category=${category}`).then(
        (r) => r.items,
      ),
    ...LIVE,
  });
}

function useInvalidateDiagnostics() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: qk.diagnostics });
}

/** Shown in the toasts: "{test} for {token} …". */
type OrderLabel = { orderId: string; testName: string; token: string };

/** Mutation key of both drawer actions; the drawer stays open while one is running. */
export const ORDER_ACTION_KEY = ['test-order-action'] as const;

const STALE_ORDER = new Set(['ORDER_NOT_OPEN', 'VISIT_NOT_OPEN', 'NOT_FOUND']);

/** The order was closed or removed meanwhile (cancelled elsewhere, visit closed). */
export function isStaleOrderError(err: unknown): boolean {
  return err instanceof ApiError && STALE_ORDER.has(err.code);
}

/**
 * Feedback lives in the hook, not the drawer, so it still shows if the drawer has gone
 * by the time the request settles. A failure while the order's drawer is open shows
 * only inside the drawer (from the mutation's `error`); the error toast is for a drawer
 * that has already closed.
 */
function useOrderActionFeedback(kind: 'complete' | 'cancel') {
  const t = useStaffT();
  const invalidate = useInvalidateDiagnostics();
  return {
    onSuccess: (_: unknown, v: OrderLabel) => {
      const names = { test: v.testName, token: v.token };
      toast(
        kind === 'complete'
          ? { title: t('diagnostics.drawer.completed', names), tone: 'success' }
          : { title: t('diagnostics.drawer.cancelled', names), tone: 'neutral' },
      );
    },
    onError: (err: unknown, v: OrderLabel) => {
      if (isOrderDrawerOpen(v.orderId)) return;
      const names = { test: v.testName, token: v.token };
      toast({
        title: t(`diagnostics.drawer.${kind}Failed`, names),
        description: isStaleOrderError(err)
          ? t('diagnostics.drawer.staleOrder')
          : errorMessage(err),
        tone: 'error',
      });
    },
    onSettled: invalidate,
  };
}

export function useCompleteOrder() {
  return useMutation({
    mutationKey: ORDER_ACTION_KEY,
    mutationFn: (v: OrderLabel & { files: File[]; resultNote?: string }) => {
      const form = new FormData();
      for (const f of v.files) form.append('files', f, f.name);
      const note = v.resultNote?.trim();
      if (note) form.append('resultNote', note);
      return apiFetch<{ order: TestOrder }>(`/tests/${v.orderId}/complete`, {
        method: 'POST',
        body: form,
      });
    },
    ...useOrderActionFeedback('complete'),
  });
}

export function useCancelOrder() {
  return useMutation({
    mutationKey: ORDER_ACTION_KEY,
    mutationFn: (v: OrderLabel & { reason: string }) =>
      apiFetch<{ order: TestOrder }>(`/tests/${v.orderId}/cancel`, {
        method: 'POST',
        body: { reason: v.reason.trim() },
      }),
    ...useOrderActionFeedback('cancel'),
  });
}

// §17.8 Fusion (Prompt 10): manual re-run after FAILED (E21), DOCTOR or TECHNICIAN.
// The 202 is followed by fusion:changed events, which refetch the viewer and the list.
export function useRunFusion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { visitId: string; token: string }) =>
      apiFetch<{ visitId: string; fusionStatus: string }>(`/fusion/${v.visitId}/run`, {
        method: 'POST',
      }),
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: qk.visit(v.visitId) });
      void qc.invalidateQueries({ queryKey: qk.diagnostics });
    },
  });
}

// ---- Prompt 13: §20.2 stats, §20.1 audit, §19 demo ----

export function useTodayStats(dept: DeptCode | null) {
  return useQuery({
    queryKey: qk.statsFor(dept),
    queryFn: () => apiFetch<TodayStats>(`/stats/today${dept ? `?dept=${dept}` : ''}`),
    placeholderData: keepPreviousData,
    ...LIVE,
  });
}

export function useAuditLog(params: AuditQuery) {
  return useQuery({
    queryKey: [...qk.audit, params],
    queryFn: () => apiFetch<AuditPage>(`/audit?${auditSearch(params)}`),
    placeholderData: keepPreviousData,
    ...LIVE,
  });
}

/** Demo status: polled every 2 s while the Demo page is open (no §15 event for it). */
export const DEMO_POLL_MS = 2000;
export function useDemoStatus() {
  return useQuery({
    queryKey: qk.demo,
    queryFn: () => apiFetch<DemoStatus>('/demo/status'),
    refetchInterval: DEMO_POLL_MS,
    retry: 2,
  });
}

export function useDemoAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (a: { action: 'start' | 'preload'; config: DemoConfig } | { action: 'stop' }) =>
      apiFetch<DemoStatus>(`/demo/${a.action}`, {
        method: 'POST',
        body: 'config' in a ? a.config : {},
      }),
    onSuccess: (status) => client.setQueryData(qk.demo, status),
  });
}

export function useDemoReset() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<DemoResetResult>('/demo/reset', { method: 'POST', body: {} }),
    onSuccess: (r) => {
      client.setQueryData(qk.demo, r.status);
      void client.invalidateQueries();
    },
  });
}
