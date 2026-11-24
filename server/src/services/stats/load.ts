import { istDate, istDateTime } from '../../lib/date.js';
import { AuditLog } from '../../models/AuditLog.js';
import { DEPT_CODES, type DeptCode } from '../../models/enums.js';
import { getSettings } from '../../models/Settings.js';
import { Visit } from '../../models/Visit.js';
import type { LeanVisit } from '../queue/queries.js';
import { computeStats, type StatsAudit, type StatsBlock, type StatsInput } from './compute.js';

/** Today's audit entries and every visit that can count today (§20.2). */
export async function loadStatsInput(now: Date): Promise<StatsInput & { dayStart: Date }> {
  const today = istDate(now);
  const dayStart = istDateTime(today, '00:00');
  const audits = await AuditLog.find(
    { at: { $gte: dayStart, $lte: now } },
    { action: 1, actorRole: 1, visitId: 1, at: 1, details: 1 },
  ).lean();
  const auditVisitIds = audits.flatMap((a) => (a.visitId ? [a.visitId] : []));
  const visits = await Visit.find(
    {
      $or: [
        { date: today },
        { status: { $in: ['WAITING', 'CALLED', 'IN_CONSULT'] } },
        { 'consults.endAt': { $gte: dayStart } },
        { missedAt: { $gte: dayStart } },
        { _id: { $in: auditVisitIds } },
      ],
    },
    {
      deptCode: 1,
      lane: 1,
      band: 1,
      status: 1,
      outcome: 1,
      date: 1,
      arrivalAt: 1,
      missedAt: 1,
      consults: 1,
      referredFromVisitId: 1,
      'triage.confidence': 1,
      'triage.llmStatus': 1,
    },
  ).lean<LeanVisit[]>();
  return {
    dayStart,
    audits: audits.map((a): StatsAudit => ({
      action: a.action,
      actorRole: a.actorRole,
      visitId: a.visitId?.toString() ?? null,
      at: a.at,
      details: (a.details ?? {}) as StatsAudit['details'],
    })),
    visits: visits.map((v) => ({
      id: v._id.toString(),
      deptCode: v.deptCode,
      lane: v.lane,
      band: v.band,
      status: v.status,
      outcome: v.outcome ?? null,
      date: v.date,
      arrivalAt: v.arrivalAt,
      missedAt: v.missedAt ?? null,
      consults: (v.consults ?? []).map((c) => ({
        lane: c.lane,
        startAt: c.startAt,
        endAt: c.endAt,
      })),
      referredFromVisitId: v.referredFromVisitId?.toString() ?? null,
      confidence: v.triage?.confidence ?? null,
      llmStatus: v.triage?.llmStatus ?? null,
    })),
  };
}

export interface TodayStats extends StatsBlock {
  date: string;
  dept: DeptCode | null;
  maxWaitMinutes: number;
  generatedAt: string;
  /** Only for the overall view (no `dept`). */
  byDept?: Record<DeptCode, StatsBlock>;
}

/** §17.10 GET /stats/today?dept= */
export async function getTodayStats(now: Date, dept?: DeptCode): Promise<TodayStats> {
  const [input, s] = await Promise.all([loadStatsInput(now), getSettings()]);
  const today = istDate(now);
  const base = { maxWaitMinutes: s.maxWaitMinutes, today, dayStart: input.dayStart, now };
  const block = computeStats(input, { ...base, ...(dept ? { dept } : {}) });
  return {
    date: today,
    dept: dept ?? null,
    maxWaitMinutes: s.maxWaitMinutes,
    generatedAt: now.toISOString(),
    ...block,
    ...(dept
      ? {}
      : {
          byDept: Object.fromEntries(
            DEPT_CODES.map((d) => [d, computeStats(input, { ...base, dept: d })]),
          ) as Record<DeptCode, StatsBlock>,
        }),
  };
}
