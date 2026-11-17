import type { Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { now } from '../lib/clock.js';
import { HttpError } from '../lib/errors.js';
import { Doctor } from '../models/Doctor.js';
import type { DeptCode } from '../models/enums.js';
import type { TransitionCtx } from '../services/visits/common.js';

/** The service ctx for the logged-in user (`requirePermission`/`authenticate` ran first). */
export function ctxOf(req: Request): TransitionCtx {
  const u = req.user;
  if (!u) throw new HttpError(401, 'UNAUTHORIZED', 'Login required');
  return {
    now: now(),
    actor: { userId: u.id, role: u.role, ...(u.doctorId ? { doctorId: u.doctorId } : {}) },
  };
}

/** A route `:id`-style param that must be an ObjectId; anything else is simply not found. */
export function idParam(req: Request, name: string = 'id'): string {
  const v = req.params[name];
  if (typeof v !== 'string' || !Types.ObjectId.isValid(v) || !/^[a-f0-9]{24}$/i.test(v)) {
    throw new HttpError(404, 'NOT_FOUND', 'Not found');
  }
  return v;
}

/** The logged-in doctor's department (403 if the doctor record is missing). */
export async function doctorDept(req: Request): Promise<DeptCode> {
  const doctor = req.user?.doctorId ? await Doctor.findById(req.user.doctorId).lean() : null;
  if (!doctor) throw new HttpError(403, 'FORBIDDEN', 'No doctor profile for this user');
  return doctor.deptCode;
}

/**
 * 'Own dept' for doctors: the dept a DOCTOR may read. With no dept asked → their own;
 * another dept → 403. Other roles get the requested dept unchanged.
 */
export async function scopeDept(
  req: Request,
  requested: DeptCode | undefined,
): Promise<DeptCode | undefined> {
  if (req.user?.role !== 'DOCTOR') return requested;
  const own = await doctorDept(req);
  if (requested && requested !== own) {
    throw new HttpError(403, 'OTHER_DEPT', 'Doctors can only see their own department');
  }
  return own;
}

export const optionalText = (max: number) => z.string().trim().max(max).optional();
