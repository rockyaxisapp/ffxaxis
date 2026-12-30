import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { isProduction } from './env.js';

/** Error carrying an HTTP status and a stable machine-readable code. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    ok: false,
    error: { code: 'not_found', message: `Route ${req.method} ${req.path} not found` },
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  // If the response has already started (e.g. a streaming handler failed midway),
  // delegate to Express's default handler instead of writing a new response.
  if (res.headersSent) {
    next(err);
    return;
  }

  // Malformed JSON bodies should be a 400, not a 500.
  if (
    err instanceof SyntaxError &&
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({
      ok: false,
      error: { code: 'invalid_json', message: 'Request body is not valid JSON' },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'validation_failed',
        message: 'Request validation failed',
        details: err.issues.map((i) => ({
          field: i.path.join('.'),
          message: i.message,
        })),
      },
    });
    return;
  }

  if (err instanceof ApiError) {
    res.status(err.status).json({
      ok: false,
      error: { code: err.code, message: err.message, details: err.details },
    });
    return;
  }

  // Firestore/Google Cloud quota or availability errors → clean 503 (never leak raw internals).
  const rawMessage = err instanceof Error ? err.message : String(err);
  if (/RESOURCE_EXHAUSTED|Quota exceeded|quota exceeded/i.test(rawMessage)) {
    res.status(503).json({
      ok: false,
      error: { code: 'service_busy', message: 'The server is busy right now. Please try again shortly.' },
    });
    return;
  }
  if (/DEADLINE_EXCEEDED|UNAVAILABLE|ETIMEDOUT/i.test(rawMessage)) {
    res.status(503).json({
      ok: false,
      error: { code: 'unavailable', message: 'Service temporarily unavailable. Please try again.' },
    });
    return;
  }

  console.error('[unhandled error]', err);
  res.status(500).json({
    ok: false,
    error: {
      code: 'internal_error',
      message: isProduction()
        ? 'Something went wrong. Please try again.'
        : `Internal error: ${err instanceof Error ? err.message : String(err)}`,
    },
  });
}
