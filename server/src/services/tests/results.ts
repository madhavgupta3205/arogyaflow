import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { Types } from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import { TestOrder } from '../../models/TestOrder.js';
import { emitEvent, testsChanged } from '../../socket/events.js';
import { audit, loadVisit, type TransitionCtx } from '../visits/common.js';
import { maybeTriggerFusion } from '../fusion/service.js';
import { markReportsReady } from '../visits/reviews.js';
import { MIME, getUploadsDir, validateUploads, type UploadCandidate } from './files.js';

async function loadOpenOrder(orderId: string) {
  if (!Types.ObjectId.isValid(orderId))
    throw new HttpError(404, 'NOT_FOUND', 'Test order not found');
  const order = await TestOrder.findById(orderId).lean();
  if (!order) throw new HttpError(404, 'NOT_FOUND', 'Test order not found');
  if (order.status !== 'ORDERED') {
    throw new HttpError(
      409,
      'ORDER_NOT_OPEN',
      `This test is already ${order.status.toLowerCase()}`,
    );
  }
  // A visit that expired (T13), was closed or was reviewed no longer takes results.
  const visit = await loadVisit(order.visitId);
  if (visit.status !== 'TESTS_PENDING') {
    throw new HttpError(409, 'VISIT_NOT_OPEN', 'This visit is no longer waiting for tests');
  }
  return order;
}

/** tests:changed for the visit, then T11 if nothing is still ORDERED (§9.5). */
async function afterOrderChange(visitId: Types.ObjectId): Promise<void> {
  const visit = await loadVisit(visitId);
  emitEvent(
    testsChanged({
      visitId: visit._id.toString(),
      publicId: visit.publicId,
      doctorId: visit.preferredDoctorId,
    }),
  );
  await markReportsReady(visit._id);
}

/**
 * §17.7 POST /tests/:orderId/complete — §9.5: 1–5 files (PDF/JPG/PNG, ≤ 10 MB; radiology
 * images only), optional note. Files are checked first, written to
 * `{uploads}/{visitId}/{orderId}/`, then the order goes ORDERED → COMPLETED atomically
 * (files are removed again if that loses). Then T11 when every order is done.
 * §9.5 fusion trigger: an MRI or PET completion with both images present starts fusion in
 * the background (the response doesn't wait for it).
 */
export async function completeTestOrder(
  ctx: TransitionCtx,
  orderId: string,
  files: UploadCandidate[],
  resultNote?: string,
) {
  const order = await loadOpenOrder(orderId);
  const check = validateUploads(files, order.category);
  if (!check.ok) throw new HttpError(check.status, check.code, check.message);

  const dir = path.join(getUploadsDir(), order.visitId.toString(), order._id.toString());
  await mkdir(dir, { recursive: true });
  const stored = await Promise.all(
    files.map(async (f, i) => {
      const kind = check.kinds[i]!;
      const name = `${nanoid(10)}.${kind}`;
      await writeFile(path.join(dir, name), f.buffer);
      return { path: name, mimeType: MIME[kind], originalName: f.originalname, size: f.size };
    }),
  );
  const updated = await TestOrder.findOneAndUpdate(
    { _id: order._id, status: 'ORDERED' },
    {
      $set: {
        status: 'COMPLETED',
        files: stored,
        completedBy: new Types.ObjectId(ctx.actor.userId.toString()),
        completedAt: ctx.now,
        ...(resultNote ? { resultNote } : {}),
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) {
    await Promise.all(stored.map((s) => rm(path.join(dir, s.path), { force: true })));
    throw new HttpError(409, 'ORDER_NOT_OPEN', 'This test was completed or cancelled meanwhile');
  }
  await afterOrderChange(order.visitId);
  maybeTriggerFusion(order.visitId, order.testKey);
  return updated;
}

/** §17.7 POST /tests/:orderId/cancel — §9.3 / E17: CANCELLED with a reason, audited. */
export async function cancelTestOrder(ctx: TransitionCtx, orderId: string, reason: string) {
  const order = await loadOpenOrder(orderId);
  const updated = await TestOrder.findOneAndUpdate(
    { _id: order._id, status: 'ORDERED' },
    { $set: { status: 'CANCELLED', cancelReason: reason } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) {
    throw new HttpError(409, 'ORDER_NOT_OPEN', 'This test was completed or cancelled meanwhile');
  }
  await audit(ctx, 'TEST_CANCELLED', order.visitId, { orderId, testKey: order.testKey }, reason);
  await afterOrderChange(order.visitId);
  return updated;
}

/**
 * §17.7 GET /files/:visitId/:orderId/:filename — only a name listed on that order of
 * that visit is served, so the path can never leave its folder.
 */
export async function resolveResultFile(visitId: string, orderId: string, filename: string) {
  if (!Types.ObjectId.isValid(visitId) || !Types.ObjectId.isValid(orderId)) return null;
  const order = await TestOrder.findOne({ _id: orderId, visitId }).lean();
  const file = order?.files.find((f) => f.path === filename);
  if (!order || !file) return null;
  return {
    root: path.join(getUploadsDir(), visitId, orderId),
    name: file.path,
    mimeType: file.mimeType,
    originalName: file.originalName,
  };
}
