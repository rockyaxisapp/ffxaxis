import { Router } from 'express';

import { asyncHandler } from '../lib/async_handler.js';
import { ApiError } from '../lib/errors.js';
import { rateLimit } from '../lib/rate_limit.js';
import { requireSession } from '../middleware/auth.js';
import {
  CreateInvitationSchema,
  CreateTeamSchema,
  InvitationIdSchema,
  LeaveTeamSchema,
  TeamListQuerySchema,
  TeamSearchQuerySchema,
  UpdateTeamSchema,
} from '../schemas/esports_schemas.js';
import {
  acceptInvitation,
  cancelInvitation,
  createTeam,
  deleteMyTeam,
  getMyTeam,
  getMyTeamHistory,
  getMyTeamId,
  leaveMyTeam,
  listCategories,
  listMyInvitations,
  listTeamInvitations,
  listTeamsInCategory,
  rejectInvitation,
  removeMember,
  sendInvitation,
  updateMyTeam,
} from '../services/esports_service.js';
import { searchPlayers } from '../services/player_search.js';

export const esportsRouter = Router();

esportsRouter.use(requireSession);

// Rate limits specific to the team features.
const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: false, error: { code: 'rate_limited', message: 'Too many searches. Slow down a little.' } },
});

const inviteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: false, error: { code: 'rate_limited', message: 'Too many invitations. Try again later.' } },
});

/* ---------------------------------------------------------------- */
/* Categories                                                         */
/* ---------------------------------------------------------------- */

esportsRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    const categories = await listCategories(false);
    res.json({ ok: true, data: { categories } });
  }),
);

/* ---------------------------------------------------------------- */
/* Public team listings (paginated, no private Team ID)               */
/* ---------------------------------------------------------------- */

esportsRouter.get(
  '/teams',
  asyncHandler(async (req, res) => {
    const query = TeamListQuerySchema.parse({ categoryId: req.query.categoryId, cursor: req.query.cursor, limit: req.query.limit });
    if (!query.categoryId) throw new ApiError(400, 'category_required', 'categoryId is required');
    const page = await listTeamsInCategory(query.categoryId, query.cursor, query.limit);
    res.json({ ok: true, data: page });
  }),
);

/* ---------------------------------------------------------------- */
/* Username search for team building (smart suggestions)              */
/* ---------------------------------------------------------------- */

esportsRouter.get(
  '/players/search',
  searchLimiter,
  asyncHandler(async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (query.length < 2) {
      res.json({ ok: true, data: { players: [] } });
      return;
    }
    // Admins may search for any player (including themselves, e.g. looking up a UID);
    // regular users never see themselves in the roster builder.
    const isAdmin = req.session!.role === 'admin';
    const page = await searchPlayers(query, req.session!.sub, undefined, { includeViewer: isAdmin });
    res.json({
      ok: true,
      data: {
        players: page.players.map((p) => ({
          uid: p.uid,
          username: p.username,
          realName: p.realName,
          ign: p.ign,
          gameUid: p.gameUid,
          gameLevel: p.gameLevel,
          gameRegion: p.gameRegion,
          avatar: p.avatar,
          gender: p.gender,
        })),
        nextCursor: page.nextCursor,
      },
    });
  }),
);

/* ---------------------------------------------------------------- */
/* My team                                                            */
/* ---------------------------------------------------------------- */

esportsRouter.get(
  '/team/me',
  asyncHandler(async (req, res) => {
    const result = await getMyTeam(req.session!.sub);
    res.json({ ok: true, data: result });
  }),
);

/** POST /api/esports/team/me/leave — leave the current team (member or leader).
 *  A leader either transfers leadership to another active member or the team is
 *  closed when they are the last member. After leaving, the user may create or
 *  join another team (one team per user). */
esportsRouter.post(
  '/team/me/leave',
  asyncHandler(async (req, res) => {
    const input = LeaveTeamSchema.parse(req.body ?? {});
    const result = await leaveMyTeam(req.session!.sub, input);
    const { invalidateTeamCategories, invalidateTeams } = await import('../lib/cache.js');
    await invalidateTeams();
    await invalidateTeamCategories();
    res.json({ ok: true, data: result });
  }),
);

esportsRouter.post(
  '/team',
  asyncHandler(async (req, res) => {
    const input = CreateTeamSchema.parse(req.body);
    const team = await createTeam(req.session!.sub, input);
    const { invalidateTeamCategories, invalidateTeams } = await import('../lib/cache.js');
    await invalidateTeams(team.id);
    await invalidateTeamCategories();
    res.status(201).json({ ok: true, data: { team } });
  }),
);

esportsRouter.patch(
  '/team/me',
  asyncHandler(async (req, res) => {
    const patch = UpdateTeamSchema.parse(req.body);
    const team = await updateMyTeam(req.session!.sub, patch);
    res.json({ ok: true, data: { team } });
  }),
);

esportsRouter.delete(
  '/team/me',
  asyncHandler(async (req, res) => {
    const reason = typeof req.query.reason === 'string' ? req.query.reason.slice(0, 240) : '';
    await deleteMyTeam(req.session!.sub, reason);
    const { invalidateTeamCategories, invalidateTeams } = await import('../lib/cache.js');
    await invalidateTeams();
    await invalidateTeamCategories();
    res.json({ ok: true, data: { deleted: true } });
  }),
);

esportsRouter.get(
  '/team/me/team-id',
  asyncHandler(async (req, res) => {
    const result = await getMyTeamId(req.session!.sub);
    res.json({ ok: true, data: result });
  }),
);

esportsRouter.get(
  '/team/me/history',
  asyncHandler(async (req, res) => {
    const history = await getMyTeamHistory(req.session!.sub);
    res.json({ ok: true, data: { history } });
  }),
);

esportsRouter.delete(
  '/team/me/members/:uid',
  asyncHandler(async (req, res) => {
    const uid = InvitationIdSchema.parse(req.params.uid);
    const reason = typeof req.query.reason === 'string' ? req.query.reason.slice(0, 240) : '';
    await removeMember(req.session!.sub, uid, reason);
    const { invalidateTeams } = await import('../lib/cache.js');
    await invalidateTeams();
    res.json({ ok: true, data: { removed: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Invitations (leader → player only; no public join requests)        */
/* ---------------------------------------------------------------- */

esportsRouter.get(
  '/team/me/invitations',
  asyncHandler(async (req, res) => {
    const invitations = await listTeamInvitations(req.session!.sub);
    res.json({ ok: true, data: { invitations } });
  }),
);

esportsRouter.post(
  '/team/me/invitations',
  inviteLimiter,
  asyncHandler(async (req, res) => {
    const input = CreateInvitationSchema.parse(req.body);
    const invitation = await sendInvitation(req.session!.sub, input.uid);
    res.status(201).json({ ok: true, data: { invitation } });
  }),
);

esportsRouter.delete(
  '/team/me/invitations/:id',
  asyncHandler(async (req, res) => {
    const id = InvitationIdSchema.parse(req.params.id);
    const invitation = await cancelInvitation(req.session!.sub, id);
    res.json({ ok: true, data: { invitation } });
  }),
);

esportsRouter.post(
  '/team/me/invitations/:id/resend',
  inviteLimiter,
  asyncHandler(async (req, res) => {
    const id = InvitationIdSchema.parse(req.params.id);
    const { resendInvitation } = await import('../services/esports_service.js');
    const invitation = await resendInvitation(req.session!.sub, id);
    res.json({ ok: true, data: { invitation } });
  }),
);

esportsRouter.get(
  '/team/me/restrictions',
  asyncHandler(async (req, res) => {
    const { getMyTeam } = await import('../services/esports_service.js');
    const { getActiveTeamPunishments, getTeamActiveMatchLocks } = await import('../services/team_restrictions.js');
    const { team } = await getMyTeam(req.session!.sub);
    if (!team) {
      res.json({ ok: true, data: { punishments: [], matchLocks: [] } });
      return;
    }
    const [punishments, matchLocks] = await Promise.all([
      getActiveTeamPunishments(team.id),
      getTeamActiveMatchLocks(team.id),
    ]);
    res.json({ ok: true, data: { punishments, matchLocks } });
  }),
);

esportsRouter.get(
  '/invitations',
  asyncHandler(async (req, res) => {
    const invitations = await listMyInvitations(req.session!.sub);
    res.json({ ok: true, data: { invitations } });
  }),
);

esportsRouter.post(
  '/invitations/:id/accept',
  asyncHandler(async (req, res) => {
    const id = InvitationIdSchema.parse(req.params.id);
    const invitation = await acceptInvitation(req.session!.sub, id);
    const { invalidateTeams } = await import('../lib/cache.js');
    await invalidateTeams();
    res.json({ ok: true, data: { invitation } });
  }),
);

esportsRouter.post(
  '/invitations/:id/reject',
  asyncHandler(async (req, res) => {
    const id = InvitationIdSchema.parse(req.params.id);
    const invitation = await rejectInvitation(req.session!.sub, id);
    res.json({ ok: true, data: { invitation } });
  }),
);

/* Search query is validated for the shared schema so the error contract is consistent. */
esportsRouter.get(
  '/team/search-check',
  asyncHandler(async (req, res) => {
    const query = TeamSearchQuerySchema.parse({ q: req.query.q ?? '' });
    res.json({ ok: true, data: { query: query.q } });
  }),
);