import { z } from 'zod';
import { AuditLog } from '../../models/AuditLog.js';
import { AUDIT_ACTIONS, DEPT_CODES, type DeptCode } from '../../models/enums.js';
import { User } from '../../models/User.js';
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
  return { items: await readable(items), page: q.page, limit: q.limit, total };
}

interface RawEntry {
  at: Date;
  actorUserId: { toString(): string };
  actorRole: string;
  action: string;
  visitId?: { toString(): string } | null;
  details?: unknown;
  reason?: string | null;
  isSimulated?: boolean | null;
}

/**
 * §11.2g readable rows (Prompt 13 addition): who (actor name), which token and dept.
 * Two batched lookups; a deleted user or visit leaves the field null.
 */
async function readable<T extends RawEntry>(items: T[]) {
  const userIds = [...new Set(items.map((i) => i.actorUserId.toString()))];
  const visitIds = [...new Set(items.flatMap((i) => (i.visitId ? [i.visitId.toString()] : [])))];
  const [users, visits] = await Promise.all([
    User.find({ _id: { $in: userIds } }, { name: 1 }).lean(),
    Visit.find(
      { _id: { $in: visitIds } },
      { token: 1, reviewToken: 1, deptCode: 1, lane: 1 },
    ).lean(),
  ]);
  const names = new Map(users.map((u) => [u._id.toString(), u.name]));
  const byVisit = new Map(visits.map((v) => [v._id.toString(), v]));
  return items.map((i) => {
    const v = i.visitId ? byVisit.get(i.visitId.toString()) : undefined;
    const details = (i.details ?? {}) as Record<string, unknown>;
    // The token the patient held when it happened, stored by audit() (Prompt 13 review),
    // so a review-lane action shows the review token. Older entries without it fall back
    // to the visit's tokens now.
    const reviewAction =
      details.lane === 'REVIEW' || i.action === 'CHECK_IN' || details.reviewToken !== undefined;
    const fallback = v ? ((reviewAction ? v.reviewToken : undefined) ?? v.token ?? null) : null;
    return {
      ...i,
      details,
      isSimulated: i.isSimulated ?? false,
      actorName: names.get(i.actorUserId.toString()) ?? null,
      token: typeof details.token === 'string' ? details.token : fallback,
      deptCode: v?.deptCode ?? (typeof details.dept === 'string' ? details.dept : null),
    };
  });
}

async function deptClauses(dept: DeptCode) {
  const visitIds = await Visit.distinct('_id', { deptCode: dept });
  return [{ visitId: { $in: visitIds } }, { 'details.dept': dept }];
}
