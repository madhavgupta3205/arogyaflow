// PRD §20.2 fairness statistics: pure, so every definition is unit-tested.
// The loader (`load.ts`) reads today's visits and audit entries; this file only counts.
import type { Band, DeptCode, Lane, Role } from '../../models/enums.js';

export const WAIT_GROUPS = ['URGENT', 'PRIORITY', 'ROUTINE', 'REVIEW'] as const;
export type WaitGroup = (typeof WAIT_GROUPS)[number];

export interface StatsVisit {
  id: string;
  deptCode: DeptCode;
  lane: Lane;
  band: Band;
  status: string;
  outcome?: string | null;
  /** The visit's first registration date (IST, YYYY-MM-DD). */
  date: string;
  arrivalAt: Date;
  missedAt?: Date | null;
  /** Every ended consult of the visit (`Visit.consults`), both lanes. */
  consults: { lane: Lane; startAt: Date; endAt: Date }[];
  referredFromVisitId?: string | null;
  confidence?: string | null;
  llmStatus?: string | null;
}

export interface StatsAudit {
  action: string;
  actorRole: Role;
  visitId?: string | null;
  at: Date;
  details: { lane?: string; band?: string; waitMinutes?: number };
}

export interface StatsInput {
  /** Visits referenced by today's audit entries plus every visit active or closed today. */
  visits: StatsVisit[];
  /** Today's audit entries (IST day). */
  audits: StatsAudit[];
}

export interface WaitStat {
  called: number;
  avgMinutes: number | null;
  maxMinutes: number | null;
}

export interface StatsBlock {
  counts: {
    registered: number;
    seen: number;
    waiting: number;
    referred: number;
    emergency: number;
    noShows: number;
  };
  waits: Record<WaitGroup, WaitStat>;
  capped: number;
  bandChanges: { staff: number; doctors: number };
  specificCalls: number;
  triage: {
    total: number;
    confidence: { HIGH: number; MEDIUM: number; LOW: number };
    /** Shares of `total`, 0–100, one decimal; null when nothing was triaged. */
    confidencePct: { HIGH: number | null; MEDIUM: number | null; LOW: number | null };
    llm: { ok: number; failed: number; skipped: number };
    /** FAILED ÷ (OK + FAILED), 0–100; null when the LLM was never asked. */
    fallbackPct: number | null;
  };
  consult: Record<Lane, { count: number; avgMinutes: number | null }>;
}

const MIN = 60_000;
const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (part: number, whole: number) => (whole === 0 ? null : round1((part / whole) * 100));

function waitStat(minutes: number[]): WaitStat {
  if (minutes.length === 0) return { called: 0, avgMinutes: null, maxMinutes: null };
  const sum = minutes.reduce((a, b) => a + b, 0);
  return {
    called: minutes.length,
    avgMinutes: round1(sum / minutes.length),
    maxMinutes: round1(Math.max(...minutes)),
  };
}

const sameDay = (d: Date | null | undefined, dayStart: Date, now: Date) =>
  !!d && d.getTime() >= dayStart.getTime() && d.getTime() <= now.getTime();

/**
 * §20.2 for one dept (or all when `dept` is undefined). Definitions (Prompt 13, approved):
 * - registered: visits whose registration date is today, referral copies left out
 *   (emergency redirects count);
 * - seen: calls − "not here" − visits still CALLED (the roster `seenToday` rule);
 * - waiting: WAITING now, both lanes;
 * - referred / emergency: today's REFERRAL / REDIRECT_EMERGENCY audit entries;
 * - no-shows: outcome NO_SHOW with the miss today;
 * - waits: the first call today per (visit, lane), arrival → called, from the call audit;
 *   NEW lane by the band at the call, the Review lane as one group;
 * - capped: NEW-lane visits whose first wait, or current wait if still WAITING, reached
 *   `maxWaitMinutes`;
 * - band changes: BAND_CHANGED by STAFF vs DOCTOR; specific calls: CALL_SPECIFIC;
 * - triage: over the registered visits; fallback = FAILED ÷ (OK + FAILED);
 * - consult: `endAt − startAt` of `Visit.consults` entries that ended today, by the
 *   lane the consult was in (a first consult still counts after the review check-in).
 */
export function computeStats(
  input: StatsInput,
  opts: { maxWaitMinutes: number; today: string; dayStart: Date; now: Date; dept?: DeptCode },
): StatsBlock {
  const { today, dayStart, now, dept } = opts;
  const byId = new Map(input.visits.map((v) => [v.id, v]));
  const inDept = (v: StatsVisit | undefined): v is StatsVisit =>
    !!v && (dept === undefined || v.deptCode === dept);
  const visits = input.visits.filter(inDept);
  const audits = input.audits.filter(
    (a) => sameDay(a.at, dayStart, now) && inDept(byId.get(a.visitId ?? '')),
  );
  const count = (action: string, pred: (a: StatsAudit) => boolean = () => true) =>
    audits.filter((a) => a.action === action && pred(a)).length;

  // Waits: first call per (visit, lane).
  const calls = audits
    .filter((a) => a.action === 'CALL_NEXT' || a.action === 'CALL_SPECIFIC')
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const firstCalls = new Map<string, StatsAudit>();
  for (const c of calls) {
    const lane = c.details.lane ?? byId.get(c.visitId!)?.lane ?? 'NEW';
    const key = `${c.visitId}:${lane}`;
    if (!firstCalls.has(key) && typeof c.details.waitMinutes === 'number') firstCalls.set(key, c);
  }
  const groups: Record<WaitGroup, number[]> = { URGENT: [], PRIORITY: [], ROUTINE: [], REVIEW: [] };
  const cappedIds = new Set<string>();
  for (const [key, c] of firstCalls) {
    const minutes = c.details.waitMinutes!;
    if (key.endsWith(':REVIEW')) {
      groups.REVIEW.push(minutes);
      continue;
    }
    const band = (c.details.band ?? byId.get(c.visitId!)?.band) as Band | undefined;
    if (band) groups[band].push(minutes);
    if (minutes >= opts.maxWaitMinutes) cappedIds.add(c.visitId!);
  }
  for (const v of visits) {
    if (v.lane === 'NEW' && v.status === 'WAITING') {
      if ((now.getTime() - v.arrivalAt.getTime()) / MIN >= opts.maxWaitMinutes) cappedIds.add(v.id);
    }
  }

  const calledNow = visits.filter(
    (v) => v.status === 'CALLED' && calls.some((c) => c.visitId === v.id),
  ).length;
  const registered = visits.filter((v) => v.date === today && !v.referredFromVisitId);

  const conf = { HIGH: 0, MEDIUM: 0, LOW: 0 };
  const llm = { ok: 0, failed: 0, skipped: 0 };
  for (const v of registered) {
    if (v.confidence === 'HIGH' || v.confidence === 'MEDIUM' || v.confidence === 'LOW') {
      conf[v.confidence] += 1;
    }
    if (v.llmStatus === 'OK') llm.ok += 1;
    else if (v.llmStatus === 'FAILED') llm.failed += 1;
    else llm.skipped += 1;
  }

  const consult = (lane: Lane) => {
    const mins = visits
      .flatMap((v) => v.consults)
      .filter(
        (c) =>
          c.lane === lane &&
          sameDay(c.endAt, dayStart, now) &&
          c.endAt.getTime() >= c.startAt.getTime(),
      )
      .map((c) => (c.endAt.getTime() - c.startAt.getTime()) / MIN);
    return {
      count: mins.length,
      avgMinutes: mins.length ? round1(mins.reduce((a, b) => a + b, 0) / mins.length) : null,
    };
  };

  const callCount = calls.length;
  return {
    counts: {
      registered: registered.length,
      seen: Math.max(0, callCount - count('NOT_HERE') - calledNow),
      waiting: visits.filter((v) => v.status === 'WAITING').length,
      referred: count('REFERRAL'),
      emergency: count('REDIRECT_EMERGENCY'),
      noShows: visits.filter((v) => v.outcome === 'NO_SHOW' && sameDay(v.missedAt, dayStart, now))
        .length,
    },
    waits: {
      URGENT: waitStat(groups.URGENT),
      PRIORITY: waitStat(groups.PRIORITY),
      ROUTINE: waitStat(groups.ROUTINE),
      REVIEW: waitStat(groups.REVIEW),
    },
    capped: cappedIds.size,
    bandChanges: {
      staff: count('BAND_CHANGED', (a) => a.actorRole === 'STAFF'),
      doctors: count('BAND_CHANGED', (a) => a.actorRole === 'DOCTOR'),
    },
    specificCalls: count('CALL_SPECIFIC'),
    triage: {
      total: registered.length,
      confidence: conf,
      confidencePct: {
        HIGH: pct(conf.HIGH, registered.length),
        MEDIUM: pct(conf.MEDIUM, registered.length),
        LOW: pct(conf.LOW, registered.length),
      },
      llm,
      fallbackPct: pct(llm.failed, llm.ok + llm.failed),
    },
    consult: { NEW: consult('NEW'), REVIEW: consult('REVIEW') },
  };
}
