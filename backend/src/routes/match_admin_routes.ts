import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';

import { asyncHandler } from '../lib/async_handler.js';
import { ApiError } from '../lib/errors.js';
import { getEnv } from '../lib/env.js';
import { isCloudinaryConfigured } from '../lib/media.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import {
  AdminMatchListQuerySchema,
  AdminReportListQuerySchema,
  CredentialsSchema,
  DisputeDecisionSchema,
  MatchCategoryInputSchema,
  MatchCategoryPatchSchema,
  MatchResultInputSchema,
  MatchSettingsSchema,
  MatchStatusSchema,
  ReportAdminPatchSchema,
  ResultStatusPatchSchema,
  SaveFieldDefinitionsSchema,
  CreateMatchSchema,
  UpdateMatchSchema,
} from '../schemas/match_schemas.js';
import {
  adminListMatches,
  createMatch,
  createMatchCategory,
  deleteMatch,
  getConfigCatalogs,
  getFieldDefinitions,
  getMatchDashboard,
  getMatchSettings,
  listMatchCategories,
  listMatchAudit,
  processScheduledMatchTransitions,
  saveFieldDefinitions,
  setMatchStatus,
  updateMatch,
  updateMatchCategory,
  updateMatchSettings,
  adminGetMatch,
} from '../services/match_service.js';
import {
  adminCancelRegistration,
  adminGetCredentialsStatus,
  adminListCredentialsOverview,
  adminPromoteWaitlist,
  adminReleaseCredentials,
  adminRevealCredentials,
  adminRevokeCredentials,
  adminSetCredentials,
  listMatchRegistrations,
  processDueCredentialReleases,
  processUpcomingMatchReminders,
} from '../services/match_registration_service.js';
import {
  adminDecideDispute,
  adminGetResult,
  adminListReports,
  adminSaveResult,
  adminSetResultStatus,
  adminUpdateReport,
  listDisputes,
} from '../services/match_result_report_service.js';

export const matchAdminRouter = Router();
matchAdminRouter.use(requireSession, requireAdmin);

function admin(req: Express.Request) {
  return { uid: req.session!.sub, email: req.session!.email, role: req.session!.role };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 40 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!/^(image|video)\//.test(file.mimetype)) {
      cb(new ApiError(400, 'invalid_file_type', 'Only image or video uploads are allowed'));
      return;
    }
    cb(null, true);
  },
});

/* ---------------------------------------------------------------- */
/* Dashboard & settings                                               */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/dashboard',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: await getMatchDashboard() });
  }),
);

matchAdminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { settings: await getMatchSettings() } });
  }),
);

matchAdminRouter.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const input = MatchSettingsSchema.parse(req.body);
    res.json({ ok: true, data: { settings: await updateMatchSettings(admin(req), input) } });
  }),
);

/* ---------------------------------------------------------------- */
/* Categories                                                         */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { categories: await listMatchCategories(true) } });
  }),
);

matchAdminRouter.post(
  '/categories',
  asyncHandler(async (req, res) => {
    const input = MatchCategoryInputSchema.parse(req.body);
    res.status(201).json({ ok: true, data: { category: await createMatchCategory(admin(req), input) } });
  }),
);

matchAdminRouter.patch(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    const patch = MatchCategoryPatchSchema.parse(req.body);
    res.json({ ok: true, data: { category: await updateMatchCategory(admin(req), String(req.params.id), patch) } });
  }),
);

/* ---------------------------------------------------------------- */
/* Config catalogs & custom field definitions                         */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/config',
  asyncHandler(async (_req, res) => {
    const [catalogs, definitions] = await Promise.all([getConfigCatalogs(), getFieldDefinitions()]);
    res.json({ ok: true, data: { ...catalogs, definitions } });
  }),
);

matchAdminRouter.get(
  '/field-definitions',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { definitions: await getFieldDefinitions() } });
  }),
);

matchAdminRouter.put(
  '/field-definitions',
  asyncHandler(async (req, res) => {
    const input = SaveFieldDefinitionsSchema.parse(req.body);
    res.json({ ok: true, data: { definitions: await saveFieldDefinitions(admin(req), input) } });
  }),
);

/* ---------------------------------------------------------------- */
/* Matches                                                            */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/matches',
  asyncHandler(async (req, res) => {
    const query = AdminMatchListQuerySchema.parse({
      status: req.query.status,
      classification: req.query.classification,
      categoryId: req.query.categoryId,
      q: req.query.q,
      competitionType: req.query.competitionType,
      cursor: req.query.cursor,
      limit: req.query.limit,
    });
    res.json({ ok: true, data: await adminListMatches(query) });
  }),
);

matchAdminRouter.post(
  '/matches',
  asyncHandler(async (req, res) => {
    const input = CreateMatchSchema.parse(req.body);
    const match = await createMatch(admin(req), input);
    res.status(201).json({ ok: true, data: { match } });
  }),
);

matchAdminRouter.get(
  '/matches/:id',
  asyncHandler(async (req, res) => {
    const [match, registrations, credentials, result, disputes, audit] = await Promise.all([
      adminGetMatch(String(req.params.id)),
      listMatchRegistrations(String(req.params.id)),
      adminGetCredentialsStatus(String(req.params.id)),
      adminGetResult(String(req.params.id)),
      listDisputes(String(req.params.id)),
      listMatchAudit(200),
    ]);
    res.json({
      ok: true,
      data: {
        match,
        registrations,
        credentials,
        result,
        disputes,
        audit: audit.filter((a) => a.matchId === String(req.params.id)),
      },
    });
  }),
);

matchAdminRouter.patch(
  '/matches/:id',
  asyncHandler(async (req, res) => {
    const patch = UpdateMatchSchema.parse(req.body);
    const match = await updateMatch(admin(req), String(req.params.id), patch);
    res.json({ ok: true, data: { match } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/status',
  asyncHandler(async (req, res) => {
    const status = MatchStatusSchema.parse(req.body?.status);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 240) : '';
    const match = await setMatchStatus(admin(req), String(req.params.id), status, reason);
    res.json({ ok: true, data: { match } });
  }),
);

matchAdminRouter.delete(
  '/matches/:id',
  asyncHandler(async (req, res) => {
    const reason = typeof req.query.reason === 'string' ? req.query.reason.slice(0, 240) : '';
    await deleteMatch(admin(req), String(req.params.id), reason);
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Registrations                                                      */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/matches/:id/registrations',
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: await listMatchRegistrations(String(req.params.id)) });
  }),
);

matchAdminRouter.delete(
  '/matches/:id/registrations/:teamId',
  asyncHandler(async (req, res) => {
    const reason = typeof req.query.reason === 'string' ? req.query.reason.slice(0, 240) : '';
    await adminCancelRegistration(admin(req), String(req.params.id), String(req.params.teamId), reason);
    res.json({ ok: true, data: { cancelled: true } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/registrations/:teamId/promote',
  asyncHandler(async (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 240) : '';
    await adminPromoteWaitlist(admin(req), String(req.params.id), String(req.params.teamId), reason);
    res.json({ ok: true, data: { promoted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Credentials                                                        */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/credentials',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { items: await adminListCredentialsOverview() } });
  }),
);

matchAdminRouter.get(
  '/matches/:id/credentials',
  asyncHandler(async (req, res) => {
    const [status, reveal] = await Promise.all([
      adminGetCredentialsStatus(String(req.params.id)),
      adminRevealCredentials(String(req.params.id)),
    ]);
    res.json({ ok: true, data: { status, credentials: { roomId: reveal.roomId, roomPassword: reveal.roomPassword } } });
  }),
);

matchAdminRouter.put(
  '/matches/:id/credentials',
  asyncHandler(async (req, res) => {
    const input = CredentialsSchema.parse(req.body);
    const status = await adminSetCredentials(admin(req), String(req.params.id), input);
    res.json({ ok: true, data: { status } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/credentials/release',
  asyncHandler(async (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 240) : '';
    const status = await adminReleaseCredentials(admin(req), String(req.params.id), reason);
    res.json({ ok: true, data: { status } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/credentials/revoke',
  asyncHandler(async (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 240) : '';
    await adminRevokeCredentials(admin(req), String(req.params.id), reason);
    res.json({ ok: true, data: { revoked: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Results & disputes                                                 */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/matches/:id/result',
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: { result: await adminGetResult(String(req.params.id)) } });
  }),
);

matchAdminRouter.put(
  '/matches/:id/result',
  asyncHandler(async (req, res) => {
    const input = MatchResultInputSchema.parse(req.body);
    const result = await adminSaveResult(admin(req), String(req.params.id), input);
    res.json({ ok: true, data: { result } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/result/status',
  asyncHandler(async (req, res) => {
    const input = ResultStatusPatchSchema.parse(req.body);
    const result = await adminSetResultStatus(admin(req), String(req.params.id), input.action, input.reason);
    res.json({ ok: true, data: { result } });
  }),
);

matchAdminRouter.get(
  '/disputes',
  asyncHandler(async (req, res) => {
    const matchId = typeof req.query.matchId === 'string' ? req.query.matchId : undefined;
    res.json({ ok: true, data: { disputes: await listDisputes(matchId) } });
  }),
);

matchAdminRouter.post(
  '/disputes/:id/decision',
  asyncHandler(async (req, res) => {
    const input = DisputeDecisionSchema.parse(req.body);
    const dispute = await adminDecideDispute(admin(req), String(req.params.id), input);
    res.json({ ok: true, data: { dispute } });
  }),
);

/* ---------------------------------------------------------------- */
/* Reports moderation                                                 */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const query = AdminReportListQuerySchema.parse({
      status: req.query.status,
      type: req.query.type,
      matchId: req.query.matchId,
      targetTeamId: req.query.targetTeamId,
      targetPlayerUid: req.query.targetPlayerUid,
      q: req.query.q,
      cursor: req.query.cursor,
      limit: req.query.limit,
    });
    res.json({ ok: true, data: await adminListReports(query) });
  }),
);

matchAdminRouter.patch(
  '/reports/:id',
  asyncHandler(async (req, res) => {
    const patch = ReportAdminPatchSchema.parse(req.body);
    const report = await adminUpdateReport(admin(req), String(req.params.id), patch);
    res.json({ ok: true, data: { report } });
  }),
);

/* ---------------------------------------------------------------- */
/* Audit logs & maintenance triggers                                   */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/audit',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { logs: await listMatchAudit(100) } });
  }),
);

matchAdminRouter.post(
  '/maintenance/run',
  asyncHandler(async (_req, res) => {
    const { runDataCleanup } = await import('../services/data_cleanup.js');
    const [expired, released, reminded, cleanup] = await Promise.all([
      processScheduledMatchTransitions(),
      processDueCredentialReleases(),
      processUpcomingMatchReminders(),
      runDataCleanup(),
    ]);
    res.json({
      ok: true,
      data: { expiredMatches: expired, releasedCredentials: released, remindedMatches: reminded, cleanup },
    });
  }),
);

/* ---------------------------------------------------------------- */
/* Uploads (cover, gallery, video, result media, dispute evidence)    */
/* ---------------------------------------------------------------- */

matchAdminRouter.post(
  '/uploads',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new ApiError(400, 'file_required', 'Attach an image or video as `file`');
    const kind: 'image' | 'video' = file.mimetype.startsWith('video/') ? 'video' : 'image';
    const name = file.originalname || `${kind} attachment`;
    if (!isCloudinaryConfigured()) {
      const uploadsRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'uploads', 'matches');
      mkdirSync(uploadsRoot, { recursive: true });
      const extension = extname(file.originalname || '').toLowerCase();
      const safeExtension = /^\.(jpe?g|png|webp|gif|avif|heic|heif|mp4|mov|webm|m4v|3gp)$/.test(extension)
        ? extension
        : kind === 'video'
          ? '.mp4'
          : '.jpg';
      const filename = `${Date.now()}_${randomUUID().slice(0, 8)}${safeExtension}`;
      writeFileSync(join(uploadsRoot, filename), file.buffer);
      res.status(201).json({ ok: true, data: { attachment: { url: `${req.protocol}://${req.get('host')}/uploads/matches/${filename}`, kind, name, size: file.buffer.length } } });
      return;
    }
    const env = getEnv();
    if (env.CLOUDINARY_URL) cloudinary.config({ secure: true });
    else cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET, secure: true });
    const uploaded = await new Promise<{ secure_url: string; bytes: number }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'ffx-axis/matches', resource_type: kind === 'video' ? 'video' : 'image' },
        (error, result) => {
          if (error || !result) {
            reject(new ApiError(502, 'upload_failed', 'Upload failed'));
            return;
          }
          resolve({ secure_url: result.secure_url, bytes: result.bytes });
        },
      );
      stream.end(file.buffer);
    });
    res.status(201).json({ ok: true, data: { attachment: { url: uploaded.secure_url, kind, name, size: uploaded.bytes } } });
  }),
);/* ---------------------------------------------------------------- */
/* Extension: competition types, templates, duplication, invites,   */
/* featured, announcements, registration management, export, bulk    */
/* ---------------------------------------------------------------- */

matchAdminRouter.get(
  '/competition-types',
  asyncHandler(async (_req, res) => {
    const ext = await import('../services/match_extension_service.js');
    res.json({ ok: true, data: { competitionTypes: await ext.listCompetitionTypes(true) } });
  }),
);

matchAdminRouter.post(
  '/competition-types',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { CompetitionTypeInputSchema } = await import('../schemas/match_extension_schemas.js');
    const input = CompetitionTypeInputSchema.parse(req.body);
    res.status(201).json({ ok: true, data: { competitionType: await ext.createCompetitionType(admin(req), input) } });
  }),
);

matchAdminRouter.patch(
  '/competition-types/:id',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { CompetitionTypePatchSchema } = await import('../schemas/match_extension_schemas.js');
    const patch = CompetitionTypePatchSchema.parse(req.body);
    res.json({ ok: true, data: { competitionType: await ext.updateCompetitionType(admin(req), String(req.params.id), patch) } });
  }),
);

matchAdminRouter.delete(
  '/competition-types/:id',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    await ext.deleteCompetitionType(admin(req), String(req.params.id));
    res.json({ ok: true, data: { deleted: true } });
  }),
);

matchAdminRouter.get(
  '/templates',
  asyncHandler(async (_req, res) => {
    const ext = await import('../services/match_extension_service.js');
    res.json({ ok: true, data: { templates: await ext.listMatchTemplates() } });
  }),
);

matchAdminRouter.post(
  '/templates',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { MatchTemplateInputSchema } = await import('../schemas/match_extension_schemas.js');
    const input = MatchTemplateInputSchema.parse(req.body);
    res.status(201).json({ ok: true, data: { template: await ext.createMatchTemplate(admin(req), input) } });
  }),
);

matchAdminRouter.delete(
  '/templates/:id',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    await ext.deleteMatchTemplate(admin(req), String(req.params.id));
    res.json({ ok: true, data: { deleted: true } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/duplicate',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const match = await ext.duplicateMatch(admin(req), String(req.params.id));
    res.status(201).json({ ok: true, data: { match } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/feature',
  asyncHandler(async (req, res) => {
    const { AdminMatchFeaturePatchSchema } = await import('../schemas/match_extension_schemas.js');
    const { adminGetMatch, updateMatch } = await import('../services/match_service.js');
    const input = AdminMatchFeaturePatchSchema.parse(req.body);
    const match = await updateMatch(admin(req), String(req.params.id), { featured: input.featured, featuredOrder: input.featuredOrder ?? 0 });
    void adminGetMatch;
    res.json({ ok: true, data: { match } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/announcements',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { MatchAnnouncementInputSchema } = await import('../schemas/match_extension_schemas.js');
    const input = MatchAnnouncementInputSchema.parse(req.body);
    const match = await ext.addMatchAnnouncement(admin(req), String(req.params.id), input);
    res.status(201).json({ ok: true, data: { match } });
  }),
);

matchAdminRouter.delete(
  '/matches/:id/announcements/:announcementId',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const match = await ext.removeMatchAnnouncement(admin(req), String(req.params.id), String(req.params.announcementId));
    res.json({ ok: true, data: { match } });
  }),
);

matchAdminRouter.get(
  '/matches/:id/invites',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    res.json({ ok: true, data: { invites: await ext.listMatchInvites(String(req.params.id)) } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/invites',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { MatchInviteInputSchema } = await import('../schemas/match_extension_schemas.js');
    const input = MatchInviteInputSchema.parse(req.body);
    const invite = await ext.createMatchInvite(admin(req), String(req.params.id), input);
    res.status(201).json({ ok: true, data: { invite } });
  }),
);

matchAdminRouter.delete(
  '/invites/:inviteId',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const invite = await ext.revokeMatchInvite(admin(req), String(req.params.inviteId));
    res.json({ ok: true, data: { invite } });
  }),
);

matchAdminRouter.get(
  '/matches/:id/registrations/full',
  asyncHandler(async (req, res) => {
    const reg = await import('../services/match_registration_service.js');
    const list = await reg.listMatchRegistrationsFull(String(req.params.id));
    res.json({ ok: true, data: { registrations: list } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/registrations/:registrationId/decision',
  asyncHandler(async (req, res) => {
    const reg = await import('../services/match_registration_service.js');
    const { AdminRegistrationPatchSchema } = await import('../schemas/match_extension_schemas.js');
    const input = AdminRegistrationPatchSchema.parse(req.body);
    const registration = await reg.adminUpdateRegistration(admin(req), String(req.params.id), String(req.params.registrationId), input.action, input.reason);
    res.json({ ok: true, data: { registration } });
  }),
);

matchAdminRouter.post(
  '/matches/:id/notify',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { AdminBulkNotifySchema } = await import('../schemas/match_extension_schemas.js');
    const input = AdminBulkNotifySchema.parse(req.body);
    const result = await ext.adminBulkNotify(admin(req), String(req.params.id), input);
    res.json({ ok: true, data: result });
  }),
);

matchAdminRouter.get(
  '/matches/:id/registrations/export',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const result = await ext.exportMatchRegistrations(String(req.params.id));
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="match-${String(req.params.id)}-registrations.csv"`);
      res.send(result.csv);
      return;
    }
    res.json({ ok: true, data: { rows: result.rows } });
  }),
);