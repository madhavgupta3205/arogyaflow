import type { Types } from 'mongoose';
import type { DeptCode, DoctorStatus, Lane } from '../../models/enums.js';
import { Doctor } from '../../models/Doctor.js';
import { Roster } from '../../models/Roster.js';
import { getSettings } from '../../models/Settings.js';
import { Visit, type VisitDoc } from '../../models/Visit.js';
import { istDate } from '../../lib/date.js';
import { computeNewLaneOrder } from './newLane.js';
import { computeReviewLaneOrder } from './reviewLane.js';
import {
  CONSULT_HISTORY_SIZE,
  averageConsultMinutes,
  countActiveDoctors,
  estimateWait,
  type WaitEstimate,
} from './estimateWait.js';
import { MS_PER_MINUTE, toQueueSettings } from './types.js';

// PRD §7.1: every queue is a query on the Visit collection, never a stored list.

export type LeanVisit = VisitDoc & { _id: Types.ObjectId };

export function loadNewLane(dept: DeptCode): Promise<LeanVisit[]> {
  return Visit.find({ deptCode: dept, status: 'WAITING', lane: 'NEW' }).lean<LeanVisit[]>();
}

export function loadReviewLane(dept: DeptCode): Promise<LeanVisit[]> {
  return Visit.find({ deptCode: dept, status: 'WAITING', lane: 'REVIEW' }).lean<LeanVisit[]>();
}

/** CALLED and IN_CONSULT visits of a dept (Staff Desk counters and CALLED rows, §11.2b). */
export function loadCalledAndInConsult(dept: DeptCode): Promise<LeanVisit[]> {
  return Visit.find({ deptCode: dept, status: { $in: ['CALLED', 'IN_CONSULT'] } }).lean<
    LeanVisit[]
  >();
}

/** §7.4 Missed list: oldest miss first, with the rejoin deadline (time remaining). */
export async function loadMissedList(
  dept: DeptCode,
): Promise<(LeanVisit & { rejoinDeadline: Date })[]> {
  const s = await getSettings();
  const rows = await Visit.find({ deptCode: dept, status: 'MISSED' })
    .sort({ missedAt: 1 })
    .lean<LeanVisit[]>();
  return rows.map((v) => ({
    ...v,
    rejoinDeadline: new Date((v.missedAt?.getTime() ?? 0) + s.missedRejoinMinutes * MS_PER_MINUTE),
  }));
}

/** §7.1 Emergency handoff: visits redirected to E-1 on `date`, by time. */
export function loadEmergencyHandoff(date: string): Promise<LeanVisit[]> {
  return Visit.find({ date, outcome: 'EMERGENCY' }).sort({ arrivalAt: 1 }).lean<LeanVisit[]>();
}

/** Roster status of each of the dept's doctors on `date` (doctorId string → status). */
export async function rosterStatuses(
  date: string,
  dept: DeptCode,
): Promise<Map<string, DoctorStatus>> {
  const doctors = await Doctor.find({ deptCode: dept }, { _id: 1 }).lean();
  const rows = await Roster.find(
    { date, doctorId: { $in: doctors.map((d) => d._id) } },
    { doctorId: 1, status: 1 },
  ).lean();
  return new Map(rows.map((r) => [r.doctorId.toString(), r.status]));
}

/**
 * §7.7 consult durations (minutes), most recent first, from `Visit.consults` (one entry
 * per ended consult, kept through a review check-in): startAt → endAt in this lane.
 * Skips any entry whose end is before its start.
 */
export async function recentConsultDurations(
  dept: DeptCode,
  lane: Lane,
  limit: number = CONSULT_HISTORY_SIZE,
): Promise<number[]> {
  const rows = await Visit.aggregate<{ startAt: Date; endAt: Date }>([
    { $match: { deptCode: dept, 'consults.lane': lane } },
    { $unwind: '$consults' },
    { $replaceRoot: { newRoot: '$consults' } },
    { $match: { lane, $expr: { $gte: ['$endAt', '$startAt'] } } },
    { $sort: { endAt: -1 } },
    { $limit: limit },
    { $project: { _id: 0, startAt: 1, endAt: 1 } },
  ]);
  return rows.map((r) => (r.endAt.getTime() - r.startAt.getTime()) / MS_PER_MINUTE);
}

/**
 * §7.7 estimate for one WAITING visit: `ahead` counts patients before it in its
 * own lane's computed order. Null if the visit is not WAITING.
 */
export async function getWaitEstimate(
  visitId: Types.ObjectId | string,
  now: Date,
): Promise<{ ahead: number; estimate: WaitEstimate } | null> {
  const visit = await Visit.findById(visitId).lean<LeanVisit>();
  if (!visit || visit.status !== 'WAITING') return null;
  const s = toQueueSettings(await getSettings());
  const dept = visit.deptCode;
  const lane = visit.lane;
  const [laneVisits, statuses, durations] = await Promise.all([
    lane === 'NEW' ? loadNewLane(dept) : loadReviewLane(dept),
    rosterStatuses(istDate(now), dept),
    recentConsultDurations(dept, lane),
  ]);
  const ordered =
    lane === 'NEW'
      ? computeNewLaneOrder(laneVisits, now, s).map((r) => r.visit)
      : computeReviewLaneOrder(laneVisits);
  const ahead = Math.max(
    0,
    ordered.findIndex((v) => v._id.equals(visit._id)),
  );
  return {
    ahead,
    estimate: estimateWait({
      ahead,
      activeDoctors: countActiveDoctors(statuses.values()),
      avgConsultMinutes: averageConsultMinutes(durations, s.defaultConsultMinutes[lane]),
    }),
  };
}
