import { Router } from 'express';

import { asyncHandler } from '../lib/async_handler.js';
import { ApiError } from '../lib/errors.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import {
  CreatorMatchConfigSchema,
  CreatorMatchInputSchema,
  CreatorMatchPatchSchema,
  MatchResultInputSchema,
  ResultStatusPatchSchema,
} from '../schemas/match_schemas.js';
import {
  createCreatorMatch,
  getCreatorMatchConfig,
  getCreatorMatchRegistrations,
  getCreatorResult,
  listCreatorMatches,
  listPublicCreatorMatches,
  publishCreatorResult,
  setCreatorMatchStatus,
  setCreatorMatchConfig,
  setCreatorPermission,
  updateCreatorMatch,
  assertCreatorOwnsMatch,
} from '../services/creator_match_service.js';

export const creatorMatchRouter = Router();
export const creatorMatchAdminRouter = Router();

/* ------------------------------------------------------------------ */
/* Public: dedicated Creators Matches section                           */
/* ------------------------------------------------------------------ */

/** GET /api/creator-matches — public Creators Matches listing. */
creatorMatchRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit ?? 30) || 30;
    const matches = await listPublicCreatorMatches(Math.max(1, Math.min(100, limit)));
    res.json({ ok: true, data: { matches } });
  }),
);

/** GET /api/creator-matches/config — admin-defined fields for the creation form. */
creatorMatchRouter.get(
  '/config',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { config: await getCreatorMatchConfig() } });
  }),
);

/* ------------------------------------------------------------------ */
/* Creator: own matches                                                 */
/* ------------------------------------------------------------------ */

creatorMatchRouter.use(requireSession);

/** GET /api/creator-matches/mine — creator's own matches. */
creatorMatchRouter.get(
  '/mine',
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: { matches: await listCreatorMatches(req.session!.sub) } });
  }),
);

/** POST /api/creator-matches — create a creator match. */
creatorMatchRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = CreatorMatchInputSchema.parse(req.body ?? {});
    const match = await createCreatorMatch(req.session!.sub, input as unknown as Record<string, unknown>);
    res.status(201).json({ ok: true, data: { match } });
  }),
);

/** PATCH /api/creator-matches/:id — edit own match. */
creatorMatchRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const patch = CreatorMatchPatchSchema.parse(req.body ?? {});
    const match = await updateCreatorMatch(req.session!.sub, String(req.params.id), patch as Record<string, unknown>);
    res.json({ ok: true, data: { match } });
  }),
);

/** POST /api/creator-matches/:id/status — cancel / complete / archive own match. */
creatorMatchRouter.post(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const status = String((req.body ?? {}).status ?? '');
    const reason = String((req.body ?? {}).reason ?? '');
    if (!['cancelled', 'success', 'archived'].includes(status)) {
      throw new ApiError(400, 'invalid_status', 'Creators can only cancel, complete or archive their match.');
    }
    const match = await setCreatorMatchStatus(req.session!.sub, String(req.params.id), status as 'cancelled' | 'success' | 'archived', reason);
    res.json({ ok: true, data: { match } });
  }),
);

/** GET /api/creator-matches/:id/registrations — owner/admin view of registrations. */
creatorMatchRouter.get(
  '/:id/registrations',
  asyncHandler(async (req, res) => {
    await assertCreatorOwnsMatch({ uid: req.session!.sub, role: req.session!.role }, String(req.params.id));
    res.json({ ok: true, data: await getCreatorMatchRegistrations(String(req.params.id)) });
  }),
);

/** GET /api/creator-matches/:id/result — current result (if any). */
creatorMatchRouter.get(
  '/:id/result',
  asyncHandler(async (req, res) => {
    await assertCreatorOwnsMatch({ uid: req.session!.sub, role: req.session!.role }, String(req.params.id));
    res.json({ ok: true, data: { result: await getCreatorResult(String(req.params.id)) } });
  }),
);

/* --------------------------- room credentials (owner only) --------------------------- */

/** GET /api/creator-matches/:id/credentials — owner view of credential status (no plaintext). */
creatorMatchRouter.get(
  '/:id/credentials',
  asyncHandler(async (req, res) => {
    await assertCreatorOwnsMatch({ uid: req.session!.sub, role: req.session!.role }, String(req.params.id));
    const reg = await import('../services/match_registration_service.js');
    const status = await reg.adminGetCredentialsStatus(String(req.params.id));
    res.json({ ok: true, data: { status } });
  }),
);

/** PUT /api/creator-matches/:id/credentials — owner saves credentials (does NOT release). */
creatorMatchRouter.put(
  '/:id/credentials',
  asyncHandler(async (req, res) => {
    await assertCreatorOwnsMatch({ uid: req.session!.sub, role: req.session!.role }, String(req.params.id));
    const { CredentialsSchema } = await import('../schemas/match_schemas.js');
    const input = CredentialsSchema.parse(req.body ?? {});
    const reg = await import('../services/match_registration_service.js');
    const status = await reg.adminSetCredentials({ uid: req.session!.sub, role: 'admin' }, String(req.params.id), input);
    res.json({ ok: true, data: { status } });
  }),
);

/** POST /api/creator-matches/:id/credentials/release — owner explicitly releases saved credentials. */
creatorMatchRouter.post(
  '/:id/credentials/release',
  asyncHandler(async (req, res) => {
    await assertCreatorOwnsMatch({ uid: req.session!.sub, role: req.session!.role }, String(req.params.id));
    const reg = await import('../services/match_registration_service.js');
    const status = await reg.adminReleaseCredentials({ uid: req.session!.sub, role: 'admin' }, String(req.params.id), String((req.body ?? {}).reason ?? ''));
    res.json({ ok: true, data: { status } });
  }),
);

/** POST /api/creator-matches/:id/result — publish result for own match. */
creatorMatchRouter.post(
  '/:id/result',
  asyncHandler(async (req, res) => {
    const input = MatchResultInputSchema.parse(req.body ?? {});
    const result = await publishCreatorResult(req.session!.sub, String(req.params.id), input);
    res.status(201).json({ ok: true, data: { result } });
  }),
);

/* ------------------------------------------------------------------ */
/* Admin: Creators Matches configuration + moderation                  */
/* ------------------------------------------------------------------ */

creatorMatchAdminRouter.use(requireSession, requireAdmin);

/** GET /api/admin/creator-matches/config */
creatorMatchAdminRouter.get(
  '/config',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { config: await getCreatorMatchConfig() } });
  }),
);

/** PATCH /api/admin/creator-matches/config — enable/disable creator matches, types, form fields. */
creatorMatchAdminRouter.patch(
  '/config',
  asyncHandler(async (req, res) => {
    const patch = CreatorMatchConfigSchema.parse(req.body ?? {});
    res.json({ ok: true, data: { config: await setCreatorMatchConfig(patch as never) } });
  }),
);

/** GET /api/admin/creator-matches — all creator matches (with owner). */
creatorMatchAdminRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const { adminListMatches } = await import('../services/match_service.js');
    const page = await adminListMatches({ competitionType: undefined, limit: 100 } as never).catch(() => ({ matches: [] }));
    const creator = (page.matches ?? []).filter(
      (m) => String((m as unknown as { classification?: string }).classification) === 'creator',
    );
    res.json({ ok: true, data: { matches: creator } });
  }),
);

/** POST /api/admin/creator-matches/users/:uid/permission — enable/disable creator permission. */
creatorMatchAdminRouter.post(
  '/users/:uid/permission',
  asyncHandler(async (req, res) => {
    const allowed = (req.body ?? {}).allowed === true;
    await setCreatorPermission(String(req.params.uid), allowed);
    res.json({ ok: true, data: { uid: String(req.params.uid), allowed } });
  }),
);

/** POST /api/admin/creator-matches/:id/status — admin moderation (cancel/archive). */
creatorMatchAdminRouter.post(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const { setMatchStatus } = await import('../services/match_service.js');
    const status = String((req.body ?? {}).status ?? '');
    const reason = String((req.body ?? {}).reason ?? '');
    const match = await setMatchStatus(
      { uid: req.session!.sub, email: req.session!.email, role: 'admin' },
      String(req.params.id),
      status as never,
      reason,
    );
    res.json({ ok: true, data: { match } });
  }),
);

/** PATCH /api/admin/creator-matches/:id/result-status — admin result override. */
creatorMatchAdminRouter.patch(
  '/:id/result-status',
  asyncHandler(async (req, res) => {
    const { adminSetResultStatus } = await import('../services/match_result_report_service.js');
    const input = ResultStatusPatchSchema.parse(req.body ?? {});
    const result = await adminSetResultStatus(
      { uid: req.session!.sub, email: req.session!.email, role: 'admin' },
      String(req.params.id),
      input.action,
      input.reason,
    );
    res.json({ ok: true, data: { result } });
  }),
);
