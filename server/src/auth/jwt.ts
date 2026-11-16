import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ROLES, type Role } from '../models/enums.js';

export interface AuthUser {
  id: string;
  role: Role;
  doctorId?: string;
}

interface Payload {
  sub: string;
  role: Role;
  doctorId?: string;
}

export function signToken(user: AuthUser): string {
  const payload: Payload = {
    sub: user.id,
    role: user.role,
    ...(user.doctorId ? { doctorId: user.doctorId } : {}),
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

/** Returns the authenticated user, or null if the token is invalid/expired. */
export function verifyToken(token: string): AuthUser | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded !== 'object' || decoded === null) return null;
    const { sub, role, doctorId } = decoded as Partial<Payload>;
    if (typeof sub !== 'string' || !ROLES.includes(role as Role)) return null;
    return { id: sub, role: role as Role, ...(typeof doctorId === 'string' ? { doctorId } : {}) };
  } catch {
    return null;
  }
}
