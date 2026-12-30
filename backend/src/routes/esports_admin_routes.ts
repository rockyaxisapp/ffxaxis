import { Router } from 'express';

import { asyncHandler } from '../lib/async_handler.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import {
  AdminAddMemberSchema,
  AdminAuditQuerySchema,
  AdminChangeLeaderSchema,
  AdminPromoteSchema,
  AdminReasonSchema,
  AdminRemoveMemberSchema,
  AdminSwapRankingSchema,
  AdminTeamListQuerySchema,
  AdminTeamPatchSchema,
  CreateCategorySchema,
  UpdateCategorySchema,
} from '../schemas/esports_schemas.js';
import {
  adminAddMember,
  adminChangeLeader,
  adminDeleteTeam,
  adminGetIntegrityReport,
  adminGetTeam,
  adminListHistory,
  adminListTeamHistory,
  adminListTeams,
  adminMoveTeam,
  adminRemoveMember,
  adminSwapRanking,
  adminUpdateTeam,
  createCategory,
  getAdminDashboard,
  invalidateCategoryCache,
  invalidatePlayerViewCache,
  listAuditLogs,
  listCategories,
  updateCategory,
} from '../services/esports_service.js';

export const esportsAdminRouter = Router();

esportsAdminRouter.use(requireSession, requireAdmin);

function admin(req: Express.Request) {
  return { uid: req.session!.sub, email: req.session!.email };
}

function cacheBustAudit(teamId?: string) {
  invalidatePlayerViewCache();
  void teamId;
}

/* ---------------------------------------------------------------- */
/* Dashboard                                                          */
/* ---------------------------------------------------------------- */

esportsAdminRouter.get(
  '/dashboard',
  asyncHandler(async (_req, res) => {
    const dashboard = await getAdminDashboard();
    res.json({ ok: true, data: dashboard });
  }),
);

esportsAdminRouter.get(
  '/integrity',
  asyncHandler(async (_req, res) => {
    const report = await adminGetIntegrityReport();
    res.json({ ok: true, data: report });
  }),
);

/* ---------------------------------------------------------------- */
/* Categories                                                         */
/* ---------------------------------------------------------------- */

esportsAdminRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    const categories = await listCategories(true);
    res.json({ ok: true, data: { categories } });
  }),
);

esportsAdminRouter.post(
  '/categories',
  asyncHandler(async (req, res) => {
    const input = CreateCategorySchema.parse(req.body);
    const category = await createCategory(admin(req), input);
    invalidateCategoryCache();
    res.status(201).json({ ok: true, data: { category } });
  }),
);

esportsAdminRouter.patch(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    const patch = UpdateCategorySchema.parse(req.body);
    const category = await updateCategory(admin(req), String(req.params.id), patch);
    invalidateCategoryCache(String(req.params.id));
    res.json({ ok: true, data: { category } });
  }),
);

/* ---------------------------------------------------------------- */
/* Teams                                                              */
/* ---------------------------------------------------------------- */

esportsAdminRouter.get(
  '/teams',
  asyncHandler(async (req, res) => {
    const query = AdminTeamListQuerySchema.parse({
      q: req.query.q,
      categoryId: req.query.categoryId,
      status: req.query.status,
      cursor: req.query.cursor,
      limit: req.query.limit,
    });
    const page = await adminListTeams(query);
    res.json({ ok: true, data: page });
  }),
);

esportsAdminRouter.get(
  '/teams/:id',
  asyncHandler(async (req, res) => {
    const team = await adminGetTeam(String(req.params.id));
    res.json({ ok: true, data: { team } });
  }),
);

esportsAdminRouter.patch(
  '/teams/:id',
  asyncHandler(async (req, res) => {
    const patch = AdminTeamPatchSchema.parse(req.body);
    const team = await adminUpdateTeam(admin(req), String(req.params.id), patch);
    cacheBustAudit(team.id);
    res.json({ ok: true, data: { team } });
  }),
);

esportsAdminRouter.delete(
  '/teams/:id',
  asyncHandler(async (req, res) => {
    const input = AdminReasonSchema.parse({ reason: req.query.reason ?? req.body?.reason ?? '' });
    await adminDeleteTeam(admin(req), String(req.params.id), input.reason);
    cacheBustAudit(String(req.params.id));
    res.json({ ok: true, data: { deleted: true } });
  }),
);

esportsAdminRouter.post(
  '/teams/:id/members',
  asyncHandler(async (req, res) => {
    const input = AdminAddMemberSchema.parse(req.body);
    const team = await adminAddMember(admin(req), String(req.params.id), input.uid, '');
    res.json({ ok: true, data: { team } });
  }),
);

esportsAdminRouter.delete(
  '/teams/:id/members/:uid',
  asyncHandler(async (req, res) => {
    const input = AdminRemoveMemberSchema.parse({
      uid: req.params.uid,
      reason: req.query.reason ?? req.body?.reason ?? '',
    });
    const team = await adminRemoveMember(admin(req), String(req.params.id), input.uid, input.reason);
    res.json({ ok: true, data: { team } });
  }),
);

esportsAdminRouter.post(
  '/teams/:id/leader',
  asyncHandler(async (req, res) => {
    const input = AdminChangeLeaderSchema.parse({
      uid: req.body?.uid,
      reason: req.body?.reason ?? '',
    });
    const team = await adminChangeLeader(admin(req), String(req.params.id), input.uid, input.reason);
    res.json({ ok: true, data: { team } });
  }),
);

esportsAdminRouter.get(
  '/teams/:id/history',
  asyncHandler(async (req, res) => {
    const history = await adminListTeamHistory(String(req.params.id));
    res.json({ ok: true, data: { history } });
  }),
);

/* ---------------------------------------------------------------- */
/* Promotion, ranking                                                  */
/* ---------------------------------------------------------------- */

esportsAdminRouter.post(
  '/teams/:id/promote',
  asyncHandler(async (req, res) => {
    const input = AdminPromoteSchema.parse(req.body);
    const team = await adminMoveTeam(admin(req), String(req.params.id), input);
    res.json({ ok: true, data: { team } });
  }),
);

esportsAdminRouter.post(
  '/teams/:id/swap-ranking',
  asyncHandler(async (req, res) => {
    const input = AdminSwapRankingSchema.parse(req.body);
    const teams = await adminSwapRanking(admin(req), String(req.params.id), input);
    res.json({ ok: true, data: teams });
  }),
);

/* ---------------------------------------------------------------- */
/* History & audit                                                     */
/* ---------------------------------------------------------------- */

esportsAdminRouter.get(
  '/history',
  asyncHandler(async (_req, res) => {
    const history = await adminListHistory(150);
    res.json({ ok: true, data: { history } });
  }),
);

esportsAdminRouter.get(
  '/audit',
  asyncHandler(async (req, res) => {
    const query = AdminAuditQuerySchema.parse({ limit: req.query.limit });
    const logs = await listAuditLogs(query.limit ?? 50);
    res.json({ ok: true, data: { logs } });
  }),
);
/* ---------------------------------------------------------------- */
/* Team system settings (global limit, per-category limits, etc.)   */
/* ---------------------------------------------------------------- */

esportsAdminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const { getTeamSettings } = await import('../services/esports_service.js');
    res.json({ ok: true, data: { settings: await getTeamSettings() } });
  }),
);

esportsAdminRouter.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const { TeamSettingsPatchSchema } = await import('../schemas/esports_schemas.js');
    const { updateTeamSettings } = await import('../services/esports_service.js');
    const patch = TeamSettingsPatchSchema.parse(req.body ?? {});
    const settings = await updateTeamSettings(admin(req), patch);
    res.json({ ok: true, data: { settings } });
  }),
);
