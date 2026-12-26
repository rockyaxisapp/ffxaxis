import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../lib/errors.js';
import { verifySessionToken, type SessionClaims } from '../lib/session.js';
import { getActiveSession } from '../lib/session_store.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      session?: SessionClaims;
    }
  }
}

/**
 * Requires a valid backend session JWT in `Authorization: Bearer <token>`
 * **and** a live `sessions/{jti}` record, so revoked sessions are rejected
 * immediately (logout deletes the record).
 */
export function requireSession(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(new ApiError(401, 'missing_token', 'Authorization header is required'));
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  let session: SessionClaims;
  try {
    session = verifySessionToken(token);
  } catch {
    next(new ApiError(401, 'invalid_token', 'Session is invalid or has expired'));
    return;
  }

  if (!session.jti) {
    next(new ApiError(401, 'invalid_token', 'Session is invalid or has expired'));
    return;
  }

  getActiveSession(session.jti, session.sub)
    .then((active) => {
      if (!active) {
        next(new ApiError(401, 'session_revoked', 'Session is invalid or has expired'));
        return;
      }
      req.session = session;
      next();
    })
    .catch((err) => next(err));
}

/** Must run after [requireSession]. Restricts access to admin sessions. */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.session) {
    next(new ApiError(401, 'missing_token', 'Authorization header is required'));
    return;
  }
  if (req.session.role !== 'admin') {
    next(new ApiError(403, 'forbidden', 'Admin access required'));
    return;
  }
  next();
}
