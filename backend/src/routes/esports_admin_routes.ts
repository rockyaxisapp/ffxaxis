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
  // Also invalidate the team cache after admin mutations (fire-and-forget).
  void import('../lib/cache.js')
    .then(({ invalidateTeamCategories, invalidateTeams }) => Promise.all([invalidateTeams(teamId), invalidateTeamCategories()]))
    .catch(() => undefined);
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
/* ---------------------------------------------------------------- */
/* Team punishments (time-limited admin restrictions)                 */
/* ---------------------------------------------------------------- */

esportsAdminRouter.get(
  '/teams/:id/punishments',
  asyncHandler(async (req, res) => {
    const { listTeamPunishments } = await import('../services/team_restrictions.js');
    const punishments = await listTeamPunishments(String(req.params.id));
    res.json({ ok: true, data: { punishments } });
  }),
);

esportsAdminRouter.post(
  '/teams/:id/punishments',
  asyncHandler(async (req, res) => {
    const { CreateTeamPunishmentSchema } = await import('../schemas/esports_schemas.js');
    const { createTeamPunishment, getTeamName } = await import('../services/team_restrictions.js');
    const { writeAuditEntry } = await import('../services/esports_service.js');
    const input = CreateTeamPunishmentSchema.parse(req.body ?? {});
    const teamId = String(req.params.id);
    let expiresAt: Date | undefined;
    if (input.expiresAt) expiresAt = new Date(input.expiresAt);
    else if (input.durationHours) expiresAt = new Date(Date.now() + input.durationHours * 60 * 60 * 1000);
    const teamName = await getTeamName(teamId);
    const punishment = await createTeamPunishment(
      admin(req),
      {
        teamId,
        type: input.type,
        reason: input.reason,
        startsAt: input.startsAt ? new Date(input.startsAt) : undefined,
        expiresAt,
      },
      teamName,
    );
    await writeAuditEntry(admin(req), 'team.punishment.create', {
      teamId,
      targetId: punishment.id,
      newState: { type: punishment.type, reason: punishment.reason, expiresAt: punishment.expiresAt },
      reason: input.reason,
    });
    res.status(201).json({ ok: true, data: { punishment } });
  }),
);

esportsAdminRouter.post(
  '/punishments/:id/revoke',
  asyncHandler(async (req, res) => {
    const { revokeTeamPunishment } = await import('../services/team_restrictions.js');
    const { writeAuditEntry } = await import('../services/esports_service.js');
    const punishment = await revokeTeamPunishment(admin(req), String(req.params.id));
    await writeAuditEntry(admin(req), 'team.punishment.revoke', {
      teamId: punishment.teamId,
      targetId: punishment.id,
      newState: { revoked: true },
      reason: 'Punishment revoked',
    });
    res.json({ ok: true, data: { punishment } });
  }),
);

esportsAdminRouter.patch(
  '/punishments/:id/extend',
  asyncHandler(async (req, res) => {
    const { ExtendTeamPunishmentSchema } = await import('../schemas/esports_schemas.js');
    const { extendTeamPunishment } = await import('../services/team_restrictions.js');
    const { writeAuditEntry } = await import('../services/esports_service.js');
    const input = ExtendTeamPunishmentSchema.parse(req.body ?? {});
    const punishment = await extendTeamPunishment(admin(req), String(req.params.id), new Date(input.expiresAt));
    await writeAuditEntry(admin(req), 'team.punishment.extend', {
      teamId: punishment.teamId,
      targetId: punishment.id,
      newState: { expiresAt: punishment.expiresAt },
      reason: 'Punishment extended',
    });
    res.json({ ok: true, data: { punishment } });
  }),
);

esportsAdminRouter.get(
  '/punishments',
  asyncHandler(async (_req, res) => {
    const { listAllTeamPunishments } = await import('../services/team_restrictions.js');
    const punishments = await listAllTeamPunishments(150);
    res.json({ ok: true, data: { punishments } });
  }),
);