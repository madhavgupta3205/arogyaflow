// PRD §19 demo mode: the live simulator. Simulated patients go through the same
// services as real ones: the triage preview with its signed token, registration
// (registerPatientVisit / registerEmergency), the §6.3 transitions, test uploads (which
// trigger real fusion) and review check-in. Nothing here writes a Visit, TestOrder or
// AuditLog directly. Every record created is `isSimulated` (§19.3).
//
// Off by default: the engine starts stopped and its config lives in memory, so a server
// restart means stopped. `tick(now)` is public so tests drive it with a fake clock.
import { istDate, istDateTime } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import type { DeptCode } from '../../models/enums.js';
import { Doctor } from '../../models/Doctor.js';
import { Patient } from '../../models/Patient.js';
import { Roster } from '../../models/Roster.js';
import { getSettings } from '../../models/Settings.js';
import { TestOrder } from '../../models/TestOrder.js';
import { User } from '../../models/User.js';
import { Visit } from '../../models/Visit.js';
import { TEST_CATALOGUE, type TestKey } from '../../seed/data/testCatalogue.js';
import type { LeanVisit } from '../queue/queries.js';
import {
  emergencyBodySchema,
  registerBodySchema,
  registerEmergency,
  registerPatientVisit,
} from '../registration/index.js';
import { settleFusion } from '../fusion/service.js';
import { completeTestOrder } from '../tests/results.js';
import { previewTriage } from '../triage/preview.js';
import type { TriageResult } from '../triage/types.js';
import { callNext, startConsult } from '../visits/call.js';
import type { Actor, TransitionCtx } from '../visits/common.js';
import { completeConsult, orderTests } from '../visits/consult.js';
import { markNotHere } from '../visits/missed.js';
import { checkInReview } from '../visits/reviews.js';
import { ensureBotActors, type BotActors } from './actors.js';
import {
  BOT_TESTS,
  BOT_TESTS_N_NO_DATASET,
  DEFAULT_DEMO_CONFIG,
  MAX_ERRORS,
  PRELOAD_COUNT,
  PRELOAD_SPREAD_MIN,
  TICK_MS,
  type DemoConfig,
} from './config.js';
import { generateArrival, type Arrival, type ReturningCandidate } from './generator.js';
import { datasetPairs, resultFilesFor } from './files.js';
import { botNotes } from './notes.js';
import {
  planCheckIn,
  planDoctor,
  planTechnician,
  type BotRates,
  type DoctorSnapshot,
} from './planner.js';
import { seededRng, type Rng } from './rng.js';

/** Reset waits at most this long for fusions in progress (the service answers in ~2 s). */
const FUSION_SETTLE_MS = 10_000;

export interface DemoDeps {
  now: () => Date;
  isHumanDriven: (doctorId: string, now: Date) => boolean;
  rng?: Rng;
  /** Tests only: other bot rates (default §19.2: 10% order tests, 5% not here). */
  rates?: BotRates;
  /** Starts the tick timer; returns a stop function. Tests pass a no-op. */
  schedule?: (fn: () => void, ms: number) => () => void;
}

export interface DemoError {
  at: string;
  action: string;
  message: string;
}

export interface DemoActivity {
  arrivals: number;
  emergencies: number;
  calls: number;
  notHere: number;
  consultsCompleted: number;
  testsOrdered: number;
  testsCompleted: number;
  checkIns: number;
  /** Actions that lost a race (409) and were skipped. */
  skipped: number;
}

const emptyActivity = (): DemoActivity => ({
  arrivals: 0,
  emergencies: 0,
  calls: 0,
  notHere: 0,
  consultsCompleted: 0,
  testsOrdered: 0,
  testsCompleted: 0,
  checkIns: 0,
  skipped: 0,
});

const defaultSchedule = (fn: () => void, ms: number) => {
  const t = setInterval(fn, ms);
  t.unref();
  return () => clearInterval(t);
};

export interface PreloadState {
  done: number;
  total: number;
  running: boolean;
  startedAt: string;
}

export class DemoEngine {
  private config: DemoConfig = DEFAULT_DEMO_CONFIG;
  private running = false;
  private startedAt: Date | null = null;
  private nextArrivalAt: Date | null = null;
  private cancelTimer: (() => void) | null = null;
  private busy = { arrivals: false, doctors: false, backOffice: false };
  private actors: BotActors | null = null;
  private preloadState: PreloadState | null = null;
  private preloadRun = 0;
  private preloadPromise: Promise<void> | null = null;
  private readonly rng: Rng;
  readonly errors: DemoError[] = [];
  activity: DemoActivity = emptyActivity();

  constructor(private readonly deps: DemoDeps) {
    this.rng = deps.rng ?? seededRng(Date.now() & 0xffffffff);
  }

  get isRunning(): boolean {
    return this.running;
  }
  get currentConfig(): DemoConfig {
    return this.config;
  }
  get preload(): PreloadState | null {
    return this.preloadState;
  }
  get since(): Date | null {
    return this.startedAt;
  }

  setConfig(config: DemoConfig): void {
    this.config = config;
  }

  /** §19.2 Start: arrivals every `arrivalIntervalSec`, bots per the toggles. */
  async start(config: DemoConfig): Promise<void> {
    this.config = config;
    this.actors = await ensureBotActors();
    const now = this.deps.now();
    if (!this.running) {
      this.running = true;
      this.startedAt = now;
      this.activity = emptyActivity();
    }
    this.nextArrivalAt = new Date(now.getTime() + config.arrivalIntervalSec * 1000);
    this.cancelTimer?.();
    this.cancelTimer = (this.deps.schedule ?? defaultSchedule)(() => {
      void this.tick();
    }, TICK_MS);
  }

  stop(): void {
    this.running = false;
    this.startedAt = null;
    this.nextArrivalAt = null;
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  /** Stops the engine and any preload in progress (Reset). */
  halt(): void {
    this.stop();
    this.preloadRun += 1;
    if (this.preloadState) this.preloadState = { ...this.preloadState, running: false };
  }

  /** One step of every job; each job never overlaps itself. */
  async tick(now: Date = this.deps.now()): Promise<void> {
    if (!this.running) return;
    await Promise.all([
      this.guard('arrivals', () => this.arrivalsJob(now)),
      this.guard('doctors', () => this.doctorsJob(now)),
      this.guard('backOffice', () => this.backOfficeJob(now)),
    ]);
  }

  private async guard(job: keyof DemoEngine['busy'], fn: () => Promise<void>): Promise<void> {
    if (this.busy[job]) return;
    this.busy[job] = true;
    try {
      await fn();
    } catch (err) {
      this.recordError(job, err);
    } finally {
      this.busy[job] = false;
    }
  }

  private recordError(action: string, err: unknown): void {
    if (err instanceof HttpError && err.status === 409) {
      this.activity.skipped += 1;
      return;
    }
    this.errors.unshift({
      at: this.deps.now().toISOString(),
      action,
      message: err instanceof Error ? err.message : String(err),
    });
    this.errors.length = Math.min(this.errors.length, MAX_ERRORS);
  }

  // ---- arrivals (bot staff desk) ------------------------------------------------

  private async arrivalsJob(now: Date): Promise<void> {
    if (!this.nextArrivalAt || now < this.nextArrivalAt) return;
    const interval = this.config.arrivalIntervalSec * 1000;
    this.nextArrivalAt = new Date(
      Math.max(this.nextArrivalAt.getTime() + interval, now.getTime() + 1),
    );
    const arrival = generateArrival(this.rng, this.config, await returningCandidates());
    await this.admit(arrival, now);
  }

  /**
   * The staff desk, as a person would do it: preview (signed), then confirm.
   * Red flag on a red-flag complaint → Emergency; a red flag the complaint doesn't
   * support → keep in OPD with a reason; LOW confidence → the complaint's band with a
   * reason (§8.8 nurse check); otherwise the suggested band.
   */
  async admit(a: Arrival, now: Date): Promise<LeanVisit | null> {
    const actors = this.actors ?? (this.actors = await ensureBotActors());
    const ctx: TransitionCtx = { now, actor: actors.staff };
    const preview = await previewTriage(a.triageInput, now, { llm: this.config.realTriage });
    // Like the Staff Desk: the token travels next to the result, not inside it.
    const { previewToken } = preview;
    const triageResult = Object.fromEntries(
      Object.entries(preview).filter(([k]) => k !== 'previewToken' && k !== 'previewExpiresAt'),
    ) as unknown as TriageResult;
    const sim = { isSimulated: true };
    try {
      if (triageResult.redFlags.length > 0 && a.template.redFlag) {
        const body = emergencyBodySchema.parse({
          patient: a.patient,
          deptCode: a.deptCode,
          triageInput: a.triageInput,
          triageResult,
          previewToken,
        });
        const v = await registerEmergency(ctx, body, sim);
        this.activity.emergencies += 1;
        return v;
      }
      const lowConfidence = triageResult.confidence === 'LOW';
      const finalBand =
        lowConfidence && triageResult.redFlags.length === 0
          ? a.template.band
          : triageResult.suggestedBand;
      const body = registerBodySchema.parse({
        patient: a.patient,
        deptCode: a.deptCode,
        followUp: a.followUp,
        triageInput: a.triageInput,
        triageResult,
        finalBand,
        ...(finalBand !== triageResult.suggestedBand
          ? { changeReason: 'Nurse check (simulated)' }
          : {}),
        ...(triageResult.redFlags.length > 0
          ? { redFlagOverrideReason: 'Simulated: not an emergency on review' }
          : {}),
        previewToken,
      });
      const { visit } = await registerPatientVisit(ctx, body, sim);
      this.activity.arrivals += 1;
      return visit;
    } catch (err) {
      // E1: a returning patient already in this dept's queue → skip this arrival.
      if (err instanceof HttpError && err.code === 'DUPLICATE_VISIT') {
        this.activity.skipped += 1;
        return null;
      }
      throw err;
    }
  }

  /**
   * §19.2 Preload morning: ~40 patients with `arrivalAt` spread over the last 0–100 min,
   * registered oldest first with the clock set to each arrival time, so tokens follow
   * arrival order and aging and the cap show at once. Runs in the background.
   */
  preloadMorning(config: DemoConfig, count: number = PRELOAD_COUNT): Promise<void> {
    if (this.preloadState?.running) {
      throw new HttpError(409, 'PRELOAD_RUNNING', 'Preload is already running');
    }
    this.config = config;
    const run = ++this.preloadRun;
    const now = this.deps.now();
    // One random time in each of `count` equal slots over the last 100 min: spread like
    // a real morning, and the oldest few are always past the 90-min cap.
    const spread = PRELOAD_SPREAD_MIN * 60_000;
    const times = Array.from(
      { length: count },
      (_, i) => new Date(now.getTime() - ((i + this.rng()) / count) * spread),
    ).sort((a, b) => a.getTime() - b.getTime());
    this.preloadState = { done: 0, total: count, running: true, startedAt: now.toISOString() };
    const go = async () => {
      for (const at of times) {
        if (run !== this.preloadRun) return;
        try {
          await this.admit(generateArrival(this.rng, config, []), at);
        } catch (err) {
          this.recordError('preload', err);
        }
        if (run !== this.preloadRun) return;
        this.preloadState = { ...this.preloadState!, done: this.preloadState!.done + 1 };
      }
      this.preloadState = { ...this.preloadState!, running: false };
    };
    this.preloadPromise = go();
    return this.preloadPromise;
  }

  /**
   * Waits for a running preload step, any job in progress and (up to 10 s) the fusions
   * they started, so Reset never races a write into a folder it is deleting.
   */
  async settle(timeoutMs = 15_000): Promise<void> {
    await this.preloadPromise?.catch(() => undefined);
    const until = Date.now() + timeoutMs;
    while (Object.values(this.busy).some(Boolean) && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 25));
    }
    await Promise.race([settleFusion(), new Promise((r) => setTimeout(r, FUSION_SETTLE_MS))]);
  }

  // ---- bot doctors -------------------------------------------------------------

  /** Today's rostered doctors with their active patient and who drives them. */
  async doctorSnapshots(now: Date): Promise<
    (DoctorSnapshot & {
      name: string;
      roomCode: string;
      userId: string | null;
      token: string | null;
    })[]
  > {
    const rows = await Roster.find({ date: istDate(now) }).lean();
    const ids = rows.map((r) => r.doctorId);
    const [doctors, users, active] = await Promise.all([
      Doctor.find({ _id: { $in: ids } }).lean(),
      User.find({ doctorId: { $in: ids }, role: 'DOCTOR' }, { doctorId: 1 }).lean(),
      Visit.find(
        { doctorId: { $in: ids }, status: { $in: ['CALLED', 'IN_CONSULT'] } },
        {
          doctorId: 1,
          status: 1,
          lane: 1,
          calledAt: 1,
          consultStartAt: 1,
          isSimulated: 1,
          token: 1,
          reviewToken: 1,
        },
      ).lean<LeanVisit[]>(),
    ]);
    const docById = new Map(doctors.map((d) => [d._id.toString(), d]));
    const userByDoc = new Map(users.map((u) => [u.doctorId!.toString(), u._id.toString()]));
    const activeByDoc = new Map(active.map((v) => [v.doctorId!.toString(), v]));
    return rows
      .filter((r) => docById.has(r.doctorId.toString()))
      .map((r) => {
        const id = r.doctorId.toString();
        const d = docById.get(id)!;
        const v = activeByDoc.get(id);
        return {
          doctorId: id,
          name: d.name,
          dept: d.deptCode,
          roomCode: r.roomCode,
          status: r.status,
          userId: userByDoc.get(id) ?? null,
          humanDriven: this.deps.isHumanDriven(id, now),
          token: v ? ((v.lane === 'REVIEW' ? v.reviewToken : v.token) ?? null) : null,
          active: v
            ? {
                visitId: v._id.toString(),
                status: v.status as 'CALLED' | 'IN_CONSULT',
                lane: v.lane,
                calledAt: v.calledAt ?? v.arrivalAt,
                consultStartAt: v.consultStartAt ?? null,
                isSimulated: v.isSimulated,
              }
            : null,
        };
      })
      .sort((a, b) => a.dept.localeCompare(b.dept) || a.name.localeCompare(b.name));
  }

  private async doctorsJob(now: Date): Promise<void> {
    if (!this.config.autoDoctors) return;
    const snaps = await this.doctorSnapshots(now);
    await Promise.all(
      snaps.map(async (d) => {
        const action = planDoctor(d, now, this.deps.rates);
        if (!action || !d.userId) return;
        const ctx: TransitionCtx = {
          now,
          actor: { userId: d.userId, role: 'DOCTOR', doctorId: d.doctorId } satisfies Actor,
        };
        try {
          await this.runDoctorAction(ctx, d.dept, action);
        } catch (err) {
          this.recordError(`doctor ${d.name}: ${action.kind}`, err);
        }
      }),
    );
  }

  private async runDoctorAction(
    ctx: TransitionCtx,
    dept: DeptCode,
    action: NonNullable<ReturnType<typeof planDoctor>>,
  ): Promise<void> {
    switch (action.kind) {
      case 'callNext': {
        const r = await callNext(ctx, { simulatedOnly: true });
        if (r.called) this.activity.calls += 1;
        return;
      }
      case 'start':
        await startConsult(ctx, action.visitId);
        return;
      case 'notHere':
        await markNotHere(ctx, action.visitId);
        this.activity.notHere += 1;
        return;
      case 'complete': {
        const v = await Visit.findById(action.visitId, { triage: 1 }).lean<LeanVisit>();
        const complaint = v?.triage?.summaryEn ?? v?.triage?.freeText ?? undefined;
        await completeConsult(ctx, action.visitId, botNotes(this.rng, dept, complaint));
        this.activity.consultsCompleted += 1;
        return;
      }
      case 'orderTests': {
        const keys: readonly TestKey[] =
          dept === 'N' && datasetPairs().length === 0 ? BOT_TESTS_N_NO_DATASET : BOT_TESTS[dept];
        const v = await Visit.findById(action.visitId, { triage: 1 }).lean<LeanVisit>();
        const complaint = v?.triage?.summaryEn ?? v?.triage?.freeText ?? undefined;
        await orderTests(
          ctx,
          action.visitId,
          keys.map((k) => ({
            testKey: k,
            category: TEST_CATALOGUE[k].category,
            locationCode: TEST_CATALOGUE[k].location,
          })),
          botNotes(this.rng, dept, complaint),
        );
        this.activity.testsOrdered += keys.length;
        return;
      }
    }
  }

  // ---- auto-technician and auto check-in ---------------------------------------

  private async backOfficeJob(now: Date): Promise<void> {
    const actors = this.actors ?? (this.actors = await ensureBotActors());
    if (this.config.autoTechnician) {
      const orders = await TestOrder.find(
        { isSimulated: true, status: 'ORDERED' },
        { orderedAt: 1, visitId: 1, testKey: 1 },
      ).lean();
      const due = new Set(
        planTechnician(
          orders.map((o) => ({ orderId: o._id.toString(), orderedAt: o.orderedAt })),
          now,
        ),
      );
      for (const o of orders) {
        if (!due.has(o._id.toString())) continue;
        const name = TEST_CATALOGUE[o.testKey as TestKey]?.name ?? o.testKey;
        try {
          await completeTestOrder(
            { now, actor: actors.tech },
            o._id.toString(),
            resultFilesFor(o.visitId.toString(), o.testKey, name),
            'Simulated result.',
          );
          this.activity.testsCompleted += 1;
        } catch (err) {
          this.recordError(`technician: ${o.testKey}`, err);
        }
      }
    }
    if (this.config.autoCheckIn) {
      // Ready time = the last order closing (completedAt, from the app clock; a
      // cancelled order has no time, so its orderedAt stands in).
      const ready = await Visit.find(
        { isSimulated: true, status: 'REPORTS_READY' },
        { _id: 1 },
      ).lean();
      const orders = await TestOrder.find(
        { visitId: { $in: ready.map((v) => v._id) } },
        { visitId: 1, completedAt: 1, orderedAt: 1 },
      ).lean();
      const readyAt = new Map<string, number>();
      for (const o of orders) {
        const k = o.visitId.toString();
        const t = (o.completedAt ?? o.orderedAt).getTime();
        readyAt.set(k, Math.max(readyAt.get(k) ?? 0, t));
      }
      const due = planCheckIn(
        ready.map((v) => ({
          visitId: v._id.toString(),
          readyAt: new Date(readyAt.get(v._id.toString()) ?? now.getTime()),
        })),
        now,
      );
      for (const id of due) {
        try {
          await checkInReview({ now, actor: actors.staff }, id);
          this.activity.checkIns += 1;
        } catch (err) {
          this.recordError('check-in', err);
        }
      }
    }
  }

  /** True after today's `opdCloseTime`: housekeeping T16 will close waiting patients. */
  async afterClose(now: Date): Promise<{ afterClose: boolean; opdCloseTime: string }> {
    const s = await getSettings();
    return {
      afterClose: now >= istDateTime(istDate(now), s.opdCloseTime),
      opdCloseTime: s.opdCloseTime,
    };
  }
}

/** Earlier simulated patients with no open visit (may come back, §8A.10). */
export async function returningCandidates(limit = 200): Promise<ReturningCandidate[]> {
  const open = await Visit.distinct('patientId', {
    isSimulated: true,
    status: { $ne: 'COMPLETED' },
  });
  const patients = await Patient.find(
    { isSimulated: true, _id: { $nin: open } },
    { name: 1, age: 1, gender: 1, phone: 1 },
  )
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  if (patients.length === 0) return [];
  const visits = await Visit.find(
    { patientId: { $in: patients.map((p) => p._id) } },
    { patientId: 1, deptCode: 1 },
  ).lean();
  const depts = new Map<string, DeptCode[]>();
  for (const v of visits) {
    const k = v.patientId.toString();
    depts.set(k, [...(depts.get(k) ?? []), v.deptCode]);
  }
  return patients.map((p) => ({
    name: p.name,
    age: p.age,
    gender: p.gender,
    phone: p.phone,
    depts: depts.get(p._id.toString()) ?? [],
  }));
}
