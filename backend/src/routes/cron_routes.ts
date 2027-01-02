import { Router } from 'express';

import { asyncHandler } from '../lib/async_handler.js';
import { ApiError } from '../lib/errors.js';

/**
 * Cron / scheduled-job trigger for match lifecycle + data cleanup.
 *
 * Works on BOTH Render (the in-process setInterval in index.ts) and Vercel
 * (this HTTP endpoint invoked by a Vercel Cron). Protected by CRON_SECRET when
 * configured (Authorization: Bearer <CRON_SECRET> or ?secret=).
 */
export const cronRouter = Router();

function authorized(req: { headers: Record<string, string | string[] | undefined>; query: Record<string, unknown> }): boolean {
  const secret = (process.env.CRON_SECRET ?? '').trim();
  if (!secret) return true; // no secret configured → allow (e.g. Vercel default cron)
  const auth = req.headers.authorization;
  const bearer = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const q = typeof req.query.secret === 'string' ? req.query.secret : '';
  return bearer === secret || q === secret;
}

cronRouter.get(
  '/match-lifecycle',
  asyncHandler(async (req, res) => {
    if (!authorized(req as never)) throw new ApiError(401, 'unauthorized', 'Invalid cron secret');
    const { processScheduledMatchTransitions } = await import('../services/match_service.js');
    const { processDueCredentialReleases } = await import('../services/match_registration_service.js');
    const { runDataCleanup } = await import('../services/data_cleanup.js');
    const [expired, released, cleanup] = await Promise.all([
      processScheduledMatchTransitions().catch(() => 0),
      processDueCredentialReleases().catch(() => 0),
      runDataCleanup().catch(() => ({ sessionsDeleted: 0, teammateRequestsDeleted: 0, invitationsExpired: 0 })),
    ]);
    res.json({ ok: true, data: { expiredOrStarted: expired, credentialsReleased: released, cleanup } });
  }),
);
