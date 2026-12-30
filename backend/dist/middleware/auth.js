import { ApiError } from '../lib/errors.js';
import { verifySessionToken } from '../lib/session.js';
import { getActiveSession } from '../lib/session_store.js';
/**
 * Requires a valid backend session JWT in `Authorization: Bearer <token>`
 * **and** a live `sessions/{jti}` record, so revoked sessions are rejected
 * immediately (logout deletes the record).
 */
export function requireSession(req, _res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        next(new ApiError(401, 'missing_token', 'Authorization header is required'));
        return;
    }
    const token = header.slice('Bearer '.length).trim();
    let session;
    try {
        session = verifySessionToken(token);
    }
    catch {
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
export function requireAdmin(req, _res, next) {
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
//# sourceMappingURL=auth.js.map