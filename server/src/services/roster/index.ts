import { Types } from 'mongoose';
import { z } from 'zod';
import { istDate, istDateTime } from '../../lib/date.js';
import { AuditLog } from '../../models/AuditLog.js';
import { User } from '../../models/User.js';
import { HttpError } from '../../lib/errors.js';
import { Doctor } from '../../models/Doctor.js';
import { Room } from '../../models/Room.js';
import { Roster } from '../../models/Roster.js';
import { Visit } from '../../models/Visit.js';
import { emitEvent, queueChanged, rosterChanged } from '../../socket/events.js';
import { audit, type TransitionCtx } from '../visits/common.js';

/** BUSY is set only by Call next / freeDoctor, never by hand. */
export const MANUAL_STATUSES = ['AVAILABLE', 'BREAK', 'OFF_DUTY'] as const;

export const rosterPatchSchema = z
  .object({
    roomCode: z.string().trim().min(1).max(10).optional(),
    status: z.enum(MANUAL_STATUSES).optional(),
  })
  .refine((v) => v.roomCode !== undefined || v.status !== undefined, {
    message: 'Give roomCode or status',
  });
export type RosterPatch = z.infer<typeof rosterPatchSchema>;

/**
 * §11.3 "Seen today" (§17 addition, Prompt 6, approved definition (a)): consults this
 * doctor started today = today's CALL_NEXT / CALL_SPECIFIC entries, minus NOT_HERE
 * entries, minus the patient still CALLED (not started yet). A review counts again. Pure.
 */
export function seenTodayCount(c: { calls: number; notHere: number; calledNow: number }): number {
  return Math.max(0, c.calls - c.notHere - c.calledNow);
}

/** Per doctor: today's call / not-here audit counts (actor = the doctor's user). */
async function auditCountsToday(doctorIds: Types.ObjectId[], now: Date) {
  const users = await User.find({ doctorId: { $in: doctorIds } }, { doctorId: 1 }).lean();
  const doctorOfUser = new Map(users.map((u) => [u._id.toString(), u.doctorId!.toString()]));
  const entries = await AuditLog.find(
    {
      actorUserId: { $in: users.map((u) => u._id) },
      action: { $in: ['CALL_NEXT', 'CALL_SPECIFIC', 'NOT_HERE'] },
      at: { $gte: istDateTime(istDate(now), '00:00'), $lte: now },
    },
    { actorUserId: 1, action: 1 },
  ).lean();
  const out = new Map<string, { calls: number; notHere: number }>();
  for (const e of entries) {
    const d = doctorOfUser.get(e.actorUserId.toString());
    if (!d) continue;
    const c = out.get(d) ?? { calls: 0, notHere: 0 };
    if (e.action === 'NOT_HERE') c.notHere += 1;
    else c.calls += 1;
    out.set(d, c);
  }
  return out;
}

/** §17.6 GET /roster/today, with doctor name, dept and room names. */
export async function listTodayRoster(now: Date) {
  const rows = await Roster.find({ date: istDate(now) }).lean();
  const doctorIds = rows.map((r) => r.doctorId);
  const [doctors, rooms, current, counts] = await Promise.all([
    Doctor.find({ _id: { $in: doctorIds } }).lean(),
    Room.find({ code: { $in: rows.map((r) => r.roomCode) } }).lean(),
    // §17 addition (Prompt 5b): the doctor's current patient (§11.2e).
    Visit.find(
      { doctorId: { $in: doctorIds }, status: { $in: ['CALLED', 'IN_CONSULT'] } },
      { doctorId: 1, status: 1, lane: 1, token: 1, reviewToken: 1 },
    ).lean(),
    auditCountsToday(doctorIds, now),
  ]);
  const doc = new Map(doctors.map((d) => [d._id.toString(), d]));
  const room = new Map(rooms.map((r) => [r.code, r]));
  const currentOf = new Map(current.map((v) => [v.doctorId!.toString(), v]));
  return rows
    .map((r) => {
      const d = doc.get(r.doctorId.toString());
      const rm = room.get(r.roomCode);
      const cur = currentOf.get(r.doctorId.toString());
      return {
        currentToken: cur
          ? ((cur.lane === 'REVIEW' ? (cur.reviewToken ?? cur.token) : cur.token) ?? null)
          : null,
        currentStatus: cur?.status ?? null,
        // §17 additions (Prompt 6, §11.3): the active visit and "Seen today".
        currentVisitId: cur?._id.toString() ?? null,
        seenToday: seenTodayCount({
          ...(counts.get(r.doctorId.toString()) ?? { calls: 0, notHere: 0 }),
          calledNow: cur?.status === 'CALLED' ? 1 : 0,
        }),
        id: r._id.toString(),
        date: r.date,
        doctorId: r.doctorId.toString(),
        doctorName: d?.name ?? '',
        deptCode: d?.deptCode ?? null,
        roomCode: r.roomCode,
        roomName: rm?.name ?? r.roomCode,
        roomNameHi: rm?.nameHi ?? r.roomCode,
        status: r.status,
      };
    })
    .sort(
      (a, b) =>
        (a.deptCode ?? '').localeCompare(b.deptCode ?? '') || a.roomCode.localeCompare(b.roomCode),
    );
}

/**
 * §17.6 PATCH /roster/:id. STAFF: room and status. DOCTOR (scope 'ownStatus'): only
 * the status of their own row. Today's roster only. A status change while the doctor
 * has a CALLED / IN_CONSULT patient is refused (approved). Audited (ROSTER_CHANGED)
 * and emits roster:changed; a status change also emits queue:changed (E8 releases
 * reservations, E9 pauses estimates).
 */
export async function updateRoster(
  ctx: TransitionCtx,
  rosterId: string,
  patch: RosterPatch,
  scope: 'all' | 'ownStatus',
) {
  if (!Types.ObjectId.isValid(rosterId))
    throw new HttpError(404, 'NOT_FOUND', 'Roster entry not found');
  const row = await Roster.findById(rosterId).lean();
  if (!row) throw new HttpError(404, 'NOT_FOUND', 'Roster entry not found');
  if (scope === 'ownStatus') {
    if (!ctx.actor.doctorId || !row.doctorId.equals(ctx.actor.doctorId)) {
      throw new HttpError(403, 'FORBIDDEN', 'Doctors can change only their own status');
    }
    if (patch.roomCode !== undefined) {
      throw new HttpError(403, 'FORBIDDEN', 'Doctors cannot change rooms');
    }
  }
  if (row.date !== istDate(ctx.now)) {
    throw new HttpError(409, 'NOT_TODAY', 'Only today’s roster can be changed');
  }
  const doctor = await Doctor.findById(row.doctorId).lean();
  if (!doctor) throw new HttpError(404, 'NOT_FOUND', 'Doctor not found');

  const set: Record<string, unknown> = {};
  if (patch.status !== undefined && patch.status !== row.status) {
    if (await Visit.exists({ doctorId: row.doctorId, status: { $in: ['CALLED', 'IN_CONSULT'] } })) {
      throw new HttpError(409, 'DOCTOR_HAS_ACTIVE_PATIENT', 'Finish the current patient first');
    }
    set.status = patch.status;
  }
  if (patch.roomCode !== undefined && patch.roomCode !== row.roomCode) {
    const room = await Room.findOne({ code: patch.roomCode }).lean();
    if (!room || room.type !== 'CONSULT') {
      throw new HttpError(400, 'INVALID_ROOM', `${patch.roomCode} is not a consultation room`);
    }
    set.roomCode = patch.roomCode;
  }
  if (Object.keys(set).length === 0) return row;

  let updated;
  try {
    // Conditional on the status read, so a concurrent Call next (AVAILABLE → BUSY) wins.
    updated = await Roster.findOneAndUpdate(
      { _id: row._id, status: row.status },
      { $set: set },
      { returnDocument: 'after' },
    ).lean();
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
      throw new HttpError(409, 'ROOM_TAKEN', `Room ${patch.roomCode} is already in use today`);
    }
    throw err;
  }
  if (!updated) throw new HttpError(409, 'CONFLICT', 'Roster changed concurrently; try again');

  await audit(ctx, 'ROSTER_CHANGED', undefined, {
    rosterId: row._id.toString(),
    doctorId: row.doctorId.toString(),
    dept: doctor.deptCode,
    from: { status: row.status, roomCode: row.roomCode },
    to: set,
  });
  emitEvent(rosterChanged(doctor.deptCode));
  if (set.status !== undefined) emitEvent(queueChanged(doctor.deptCode));
  return updated;
}
