import type { RequestHandler } from 'express';
import { HttpError } from '../lib/errors.js';
import type { Role } from '../models/enums.js';
import { verifyToken, type AuthUser } from './jwt.js';
import { can, isPublic, type Permission, type Scope } from './permissions.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      permissionScope?: Scope;
    }
  }
}

/** Requires a valid `Authorization: Bearer <JWT>`; sets req.user. */
export const authenticate: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
  const user = token ? verifyToken(token) : null;
  if (!user) {
    next(new HttpError(401, 'UNAUTHORIZED', 'Login required'));
    return;
  }
  req.user = user;
  next();
};

/** Allows only the listed roles (use after authenticate). */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'UNAUTHORIZED', 'Login required'));
    if (!roles.includes(req.user.role))
      return next(new HttpError(403, 'FORBIDDEN', 'Not allowed for your role'));
    next();
  };
}

/**
 * Checks the §4.2 matrix for `action`. Public actions pass without a token.
 * Otherwise authenticates, then sets req.permissionScope so the handler can
 * enforce 'ownStatus' / 'ownDept'.
 */
export function requirePermission(action: Permission): RequestHandler[] {
  if (isPublic(action)) {
    return [
      (req, _res, next) => {
        req.permissionScope = can('PUBLIC', action) ?? undefined;
        next();
      },
    ];
  }
  return [
    authenticate,
    (req, _res, next) => {
      const scope = req.user ? can(req.user.role, action) : null;
      if (!scope) return next(new HttpError(403, 'FORBIDDEN', 'Not allowed for your role'));
      req.permissionScope = scope;
      next();
    },
  ];
}
