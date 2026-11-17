import { z } from 'zod';
import { AuditLog } from '../../models/AuditLog.js';
import { AUDIT_ACTIONS, DEPT_CODES, type DeptCode } from '../../models/enums.js';
import { Visit } from '../../models/Visit.js';

export const AUDIT_DEFAULT_LIMIT = 50;
export const AUDIT_MAX_LIMIT = 200;

export const auditQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  action: z.enum(AUDIT_ACTIONS).optional(),
  dept: z.enum(DEPT_CODES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(AUDIT_MAX_LIMIT).default(AUDIT_DEFAULT_LIMIT),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

/**
 * §17.10 GET /audit — newest first, paginated. `dept` matches entries about a visit
 * of that dept, or roster entries recording that dept (`details.dept`).
 */
export async function queryAudit(q: AuditQuery) {
  const filter: Record<string, unknown> = {};
  if (q.from || q.to) {
    filter.at = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  }
  if (q.action) filter.action = q.action;
  if (q.dept) filter.$or = await deptClauses(q.dept);
  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ at: -1, _id: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { items, page: q.page, limit: q.limit, total };
}

async function deptClauses(dept: DeptCode) {
  const visitIds = await Visit.distinct('_id', { deptCode: dept });
  return [{ visitId: { $in: visitIds } }, { 'details.dept': dept }];
}
