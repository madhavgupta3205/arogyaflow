import type { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import type { DeptCode } from '../../models/enums.js';
import { Doctor } from '../../models/Doctor.js';
import { Patient } from '../../models/Patient.js';
import { Room } from '../../models/Room.js';
import { getSettings } from '../../models/Settings.js';
import {
  averageConsultMinutes,
  countActiveDoctors,
  estimateWait,
  type WaitEstimate,
} from './estimateWait.js';
import { computeNewLaneOrder } from './newLane.js';
import {
  loadCalledAndInConsult,
  loadMissedList,
  loadNewLane,
  loadReviewLane,
  recentConsultDurations,
  rosterStatuses,
  type LeanVisit,
} from './queries.js';
import { computeReviewLaneOrder } from './reviewLane.js';
import { toQueueSettings } from './types.js';

/** §7.7 per row: patients ahead in the same lane and the estimate. Pure. */
export function annotateLane<T>(
  ordered: readonly T[],
  avgConsultMinutes: number,
  activeDoctors: number,
): { row: T; ahead: number; estimate: WaitEstimate }[] {
  return ordered.map((row, ahead) => ({
    row,
    ahead,
    estimate: estimateWait({ ahead, activeDoctors, avgConsultMinutes }),
  }));
}

interface PatientInfo {
  name: string;
  age: number;
  gender: string;
}

function visitRow(v: LeanVisit, patients: Map<string, PatientInfo>) {
  const p = patients.get(v.patientId.toString());
  return {
    id: v._id.toString(),
    publicId: v.publicId,
    token: v.lane === 'REVIEW' ? (v.reviewToken ?? v.token) : v.token,
    lane: v.lane,
    status: v.status,
    band: v.band,
    tags: v.tags,
    arrivalAt: v.arrivalAt,
    patient: p ? { name: p.name, age: p.age, gender: p.gender } : null,
    rejoinCount: v.rejoinCount,
    rejoinPosition: v.rejoinPosition ?? null,
    preferredDoctorId: v.preferredDoctorId?.toString() ?? null,
    reviewReservedUntil: v.reviewReservedUntil ?? null,
    confidence: v.triage?.confidence,
    redFlags: v.triage?.redFlags ?? [],
    // §17 addition (Prompt 6, §11.3 "top reason"). STAFF/DOCTOR route only.
    topReason: v.triage?.reasons?.[0] ?? null,
  };
}

/**
 * §17.4 GET /queues/:dept — every lane is a query on Visit (§7.1), ordered and
 * scored at request time (§7.2, §7.3), with §7.7 estimates and counters.
 */
export async function buildQueueView(dept: DeptCode, now: Date) {
  const s = toQueueSettings(await getSettings());
  const [news, reviews, missed, active, statuses, newDur, reviewDur] = await Promise.all([
    loadNewLane(dept),
    loadReviewLane(dept),
    loadMissedList(dept),
    loadCalledAndInConsult(dept),
    rosterStatuses(istDate(now), dept),
    recentConsultDurations(dept, 'NEW'),
    recentConsultDurations(dept, 'REVIEW'),
  ]);
  const calledVisits = active.filter((v) => v.status === 'CALLED');
  const ids: Types.ObjectId[] = [...news, ...reviews, ...missed, ...calledVisits].map(
    (v) => v.patientId,
  );
  const patients = new Map(
    (await Patient.find({ _id: { $in: ids } }, { name: 1, age: 1, gender: 1 }).lean()).map((p) => [
      p._id.toString(),
      { name: p.name, age: p.age, gender: p.gender } as PatientInfo,
    ]),
  );
  const activeDoctors = countActiveDoctors(statuses.values());
  const newAvg = averageConsultMinutes(newDur, s.defaultConsultMinutes.NEW);
  const reviewAvg = averageConsultMinutes(reviewDur, s.defaultConsultMinutes.REVIEW);

  const newLane = annotateLane(computeNewLaneOrder(news, now, s), newAvg, activeDoctors).map(
    ({ row, ahead, estimate }) => ({
      ...visitRow(row.visit, patients),
      score: Math.round(row.score * 10) / 10,
      waitMinutes: Math.floor(row.waitMinutes),
      capped: row.capped,
      ahead,
      estimate,
    }),
  );
  const reviewLane = annotateLane(computeReviewLaneOrder(reviews), reviewAvg, activeDoctors).map(
    ({ row, ahead, estimate }) => ({
      ...visitRow(row, patients),
      waitMinutes: Math.floor((now.getTime() - row.arrivalAt.getTime()) / 60_000),
      ahead,
      estimate,
    }),
  );
  const missedList = missed.map((v) => ({
    ...visitRow(v, patients),
    missedAt: v.missedAt ?? null,
    rejoinDeadline: v.rejoinDeadline,
  }));

  // §17 addition (Prompt 5b): CALLED rows with their room, for the Staff Desk Queues
  // page (§11.2b "CALLED → room"). STAFF/DOCTOR route only; never on public routes.
  const [rooms, doctors] = await Promise.all([
    Room.find({
      code: { $in: calledVisits.flatMap((v) => (v.roomCode ? [v.roomCode] : [])) },
    }).lean(),
    Doctor.find({ _id: { $in: calledVisits.map((v) => v.doctorId).filter(Boolean) } }).lean(),
  ]);
  const roomName = new Map(rooms.map((r) => [r.code, r.name]));
  const doctorName = new Map(doctors.map((d) => [d._id.toString(), d.name]));
  const called = calledVisits
    .sort((a, b) => (a.calledAt?.getTime() ?? 0) - (b.calledAt?.getTime() ?? 0))
    .map((v) => ({
      ...visitRow(v, patients),
      calledAt: v.calledAt ?? null,
      roomCode: v.roomCode ?? null,
      roomName: (v.roomCode && roomName.get(v.roomCode)) ?? v.roomCode ?? null,
      doctorName: (v.doctorId && doctorName.get(v.doctorId.toString())) ?? null,
      waitMinutes: Math.max(0, Math.floor((now.getTime() - v.arrivalAt.getTime()) / 60_000)),
    }));

  return {
    dept,
    newLane,
    reviewLane,
    missed: missedList,
    called,
    counters: {
      newWaiting: newLane.length,
      reviewWaiting: reviewLane.length,
      missed: missedList.length,
      called: called.length,
      inConsult: active.length - called.length,
      doctorsAvailable: [...statuses.values()].filter((st) => st === 'AVAILABLE').length,
      activeDoctors,
      paused: activeDoctors === 0, // §7.8 / E9
      avgConsultMinutes: { NEW: newAvg, REVIEW: reviewAvg },
    },
  };
}
