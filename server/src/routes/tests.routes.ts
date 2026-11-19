import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate, requirePermission, requireRole } from '../auth/middleware.js';
import { now } from '../lib/clock.js';
import { HttpError } from '../lib/errors.js';
import {
  MAX_FILES,
  MAX_FILE_BYTES,
  cancelTestOrder,
  completeTestOrder,
  completedTodayQuerySchema,
  loadCompletedToday,
  loadWorklist,
  resolveResultFile,
  worklistQuerySchema,
} from '../services/tests/index.js';
import { ctxOf, idParam } from './helpers.js';

// §17.7 Diagnostics (TECHNICIAN) + authenticated file download.
export const testsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(), // checked before anything touches the disk
  limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES },
});

/** multer errors → the §17 error shape (E23: a clear message). */
const receiveFiles: RequestHandler = (req, res, next) => {
  upload.array('files', MAX_FILES)(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(new HttpError(413, 'FILE_TOO_LARGE', 'Each file must be 10 MB or smaller'));
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(
          new HttpError(400, 'TOO_MANY_FILES', `Upload 1–${MAX_FILES} files in the "files" field`),
        );
      }
      return next(new HttpError(400, 'UPLOAD_ERROR', err.message));
    }
    next(err);
  });
};

testsRouter.get('/tests/worklist', ...requirePermission('diagnostics'), async (req, res) => {
  const q = worklistQuerySchema.parse(req.query);
  res.json({ items: await loadWorklist(q, now()) });
});

// §17 addition (Prompt 8): the §11.4 "Recently completed (today)" list.
testsRouter.get('/tests/completed-today', ...requirePermission('diagnostics'), async (req, res) => {
  const q = completedTodayQuerySchema.parse(req.query);
  res.json({ items: await loadCompletedToday(q, now()) });
});

testsRouter.post(
  '/tests/:orderId/complete',
  ...requirePermission('diagnostics'),
  receiveFiles,
  async (req, res) => {
    const { resultNote } = z
      .object({ resultNote: z.string().trim().max(2000).optional() })
      .parse(req.body ?? {});
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const order = await completeTestOrder(
      ctxOf(req),
      idParam(req, 'orderId'),
      files.map((f) => ({ originalname: f.originalname, size: f.size, buffer: f.buffer })),
      resultNote || undefined,
    );
    res.json({ order });
  },
);

testsRouter.post(
  '/tests/:orderId/cancel',
  ...requirePermission('diagnostics'),
  async (req, res) => {
    const { reason } = z.object({ reason: z.string().trim().min(1).max(500) }).parse(req.body);
    res.json({ order: await cancelTestOrder(ctxOf(req), idParam(req, 'orderId'), reason) });
  },
);

// Result files: the doctor reviewing and the technician who uploads (approved).
testsRouter.get(
  '/files/:visitId/:orderId/:filename',
  authenticate,
  requireRole('DOCTOR', 'TECHNICIAN'),
  async (req, res) => {
    const filename = String(req.params.filename);
    const f = await resolveResultFile(idParam(req, 'visitId'), idParam(req, 'orderId'), filename);
    if (!f) throw new HttpError(404, 'NOT_FOUND', 'File not found');
    res.type(f.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    await new Promise<void>((resolve, reject) => {
      res.sendFile(f.name, { root: f.root, dotfiles: 'deny' }, (err) => {
        if (err) reject(new HttpError(404, 'NOT_FOUND', 'File not found'));
        else resolve();
      });
    });
  },
);
