import { STATUS_CODES } from 'node:http';
import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

/** Error with an HTTP status and a stable code; rendered as { error: { code, message } } (PRD §17). */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** Extra data for the client, rendered as `error.details` (e.g. E1's existing token). */
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

// Express identifies error handlers by arity, so `_next` must stay.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }
  if (err instanceof ZodError) {
    const message = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message } });
    return;
  }
  // express.json() parse errors
  if (errType(err) === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Malformed JSON body' } });
    return;
  }
  if (errType(err) === 'entity.too.large') {
    res
      .status(413)
      .json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } });
    return;
  }
  // Any other client error (body-parser, http-errors, …) keeps its status, in the §17 shape.
  const status = clientErrorStatus(err);
  if (status) {
    res
      .status(status)
      .json({ error: { code: statusCode(status), message: clientMessage(err, status) } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
};

function errType(err: unknown): unknown {
  return err && typeof err === 'object' && 'type' in err ? err.type : undefined;
}

/** `status` / `statusCode` of a non-HttpError if it is a 4xx, else null. */
function clientErrorStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const raw = 'status' in err ? err.status : 'statusCode' in err ? err.statusCode : undefined;
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 400 && raw < 500 ? raw : null;
}

/** 415 → UNSUPPORTED_MEDIA_TYPE, from Node's status text. */
function statusCode(status: number): string {
  return (STATUS_CODES[status] ?? 'Bad Request').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
}

/** The error's own message only if it is marked safe to show (http-errors `expose`). */
function clientMessage(err: unknown, status: number): string {
  const expose = !!err && typeof err === 'object' && 'expose' in err && err.expose === true;
  return expose && err instanceof Error && err.message
    ? err.message
    : (STATUS_CODES[status] ?? 'Bad request');
}
