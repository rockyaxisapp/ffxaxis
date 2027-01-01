import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, type Request } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';

import { asyncHandler } from '../lib/async_handler.js';
import { ApiError } from '../lib/errors.js';
import { getEnv } from '../lib/env.js';
import { firestore } from '../lib/firebase.js';
import { isCloudinaryConfigured } from '../lib/media.js';
import { rateLimit } from '../lib/rate_limit.js';
import { requireSession } from '../middleware/auth.js';
import {
  CreateReportSchema,
  DisputeInputSchema,
  MatchListQuerySchema,
  MatchStatusSchema,
} from '../schemas/match_schemas.js';
import {
  adminGetMatch,
  listPublicMatches,
} from '../services/match_service.js';
import {
  cancelRegistration,
  getMatchCredentialsForUser,
  getMyRegistrationForMatch,
  getPublicCredentialStatus,
  getRegistrationEligibility,
  listMatchRegistrations,
  registerTeamForMatch,
} from '../services/match_registration_service.js';
import {
  createReport,
  getPublicResult,
  hasReportedMatch,
  listMyRegisteredMatches,
  listMyReports,
  submitDispute,
} from '../services/match_result_report_service.js';
import { getFieldDefinitions } from '../services/match_service.js';

export const matchRouter = Router();
matchRouter.use(requireSession);

const reportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: false, error: { code: 'rate_limited', message: 'Too many report submissions. Try again later.' } },
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = /^(image|video)\//.test(file.mimetype);
    if (!ok) {
      cb(new ApiError(400, 'invalid_file_type', 'Only image or video uploads are allowed'));
      return;
    }
    cb(null, true);
  },
});

function configureCloudinary(): void {
  const env = getEnv();
  if (env.CLOUDINARY_URL) {
    cloudinary.config({ secure: true });
    return;
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

/** Shared upload handler: Cloudinary when configured, local `uploads/matches` fallback in dev. */
async function storeUpload(file: Express.Multer.File, req: Request): Promise<{ url: string; kind: 'image' | 'video'; name: string; size: number }> {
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
    return { url: `${req.protocol}://${req.get('host')}/uploads/matches/${filename}`, kind, name, size: file.buffer.length };
  }
  configureCloudinary();
  const uploaded = await new Promise<{ secure_url: string; bytes: number }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'ffx-axis/matches', resource_type: kind === 'video' ? 'video' : 'image' },
      (error, result) => {
        if (error || !result) {
          reject(new ApiError(502, 'upload_failed', 'Match media upload failed'));
          return;
        }
        resolve({ secure_url: result.secure_url, bytes: result.bytes });
      },
    );
    stream.end(file.buffer);
  });
  return { url: uploaded.secure_url, kind, name, size: uploaded.bytes };
}

/* ------------------------------------------------------------------ */
/* Public match browsing                                               */
/* ------------------------------------------------------------------ */

matchRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = MatchListQuerySchema.parse({
      status: req.query.status,
      categoryId: req.query.categoryId,
      competitionType: req.query.competitionType,
      q: req.query.q,
      cursor: req.query.cursor,
      limit: req.query.limit,
    });
    const page = await listPublicMatches(query);
    res.json({ ok: true, data: page });
  }),
);

/* ---------------------------------------------------------------- */
/* Extension: classification filters, My Matches, saved, invites     */
/* ---------------------------------------------------------------- */

matchRouter.get(
  '/search',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { MatchFilterQuerySchema } = await import('../schemas/match_extension_schemas.js');
    const filter = MatchFilterQuerySchema.parse(req.query);
    const page = await ext.searchMatchesForUser(req.session!.sub, filter);
    res.json({ ok: true, data: page });
  }),
);

matchRouter.get(
  '/my',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { MyMatchesQuerySchema } = await import('../schemas/match_extension_schemas.js');
    const query = MyMatchesQuerySchema.parse(req.query);
    const page = await ext.listMyMatchesForUser(req.session!.sub, query);
    res.json({ ok: true, data: page });
  }),
);

matchRouter.get(
  '/competition-types',
  asyncHandler(async (_req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const types = await ext.listCompetitionTypes(false);
    res.json({
      ok: true,
      data: {
        competitionTypes: types.map((t) => ({
          id: t.id,
          label: t.label,
          description: t.description,
          icon: t.icon,
          color: t.color,
          defaultRegistrationType: t.defaultRegistrationType,
        })),
      },
    });
  }),
);

matchRouter.get(
  '/saved/ids',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const ids = await ext.listSavedMatchIds(req.session!.sub);
    res.json({ ok: true, data: { matchIds: ids } });
  }),
);

matchRouter.post(
  '/saved',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { SavedMatchSchema } = await import('../schemas/match_extension_schemas.js');
    const input = SavedMatchSchema.parse(req.body);
    const result = await ext.toggleSavedMatch(req.session!.sub, input.matchId);
    res.json({ ok: true, data: result });
  }),
);

matchRouter.post(
  '/invites/accept',
  asyncHandler(async (req, res) => {
    const ext = await import('../services/match_extension_service.js');
    const { MatchInviteAcceptSchema } = await import('../schemas/match_extension_schemas.js');
    const input = MatchInviteAcceptSchema.parse(req.body);
    if (!input.token) throw new ApiError(400, 'token_required', 'Invitation token is required');
    const invite = await ext.acceptMatchInvite(req.session!.sub, input.token);
    res.json({ ok: true, data: { invite } });
  }),
);

matchRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const match = await adminGetMatch(String(req.params.id));
    if (match.status === 'draft' || match.status === 'archived') {
      throw new ApiError(404, 'match_not_found', 'Match not found');
    }
    // Private / hidden / invite-only matches are only disclosed to authorized users.
    if (match.visibility !== 'public') {
      const ext = await import('../services/match_extension_service.js');
      const inv = await ext.listMatchInvites(match.id);
      const uid = req.session!.sub;
      const invited = inv.some((i) => i.status === 'pending' && i.uid === uid);
      const userDoc = await firestore().collection('users').doc(uid).get();
      const isAdmin = String(userDoc.data()?.role ?? '') === 'admin';
      const regs = await listMatchRegistrations(match.id);
      const registered = [...regs.confirmed, ...regs.waitlisted, ...regs.pending].some((r) => r.leaderUid === uid || r.uid === uid || r.roster.some((p) => p.uid === uid));
      if (!invited && !isAdmin && !registered) {
        throw new ApiError(404, 'match_not_found', 'Match not found');
      }
    }
    const teamIdQuery = typeof req.query.teamId === 'string' && req.query.teamId.trim() ? req.query.teamId.trim() : undefined;
    const [credentialStatus, result, registration, eligibility] = await Promise.all([
      getPublicCredentialStatus(match.id),
      getPublicResult(match.id),
      getMyRegistrationForMatch(req.session!.sub, match.id),
      getRegistrationEligibility(req.session!.sub, match.id, teamIdQuery),
    ]);
    const regMod = await import('../services/match_registration_service.js');
    const leave = regMod.canLeaveMatch(match);
    res.json({
      ok: true,
      data: {
        match,
        credentials: credentialStatus,
        result,
        registration,
        eligibility,
        canLeave: leave.allowed,
        leaveReason: leave.reason,
        reported: await hasReportedMatch(req.session!.sub, match.id),
      },
    });
  }),
);

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

matchRouter.post(
  '/:id/register',
  asyncHandler(async (req, res) => {
    const token = typeof req.body?.inviteToken === 'string' ? req.body.inviteToken : undefined;
    const teamId = typeof req.body?.teamId === 'string' && req.body.teamId.trim() ? req.body.teamId.trim() : undefined;
    const playerUids = Array.isArray(req.body?.playerUids) ? (req.body.playerUids as unknown[]).filter((v): v is string => typeof v === 'string') : undefined;
    const result = await registerTeamForMatch(req.session!.sub, String(req.params.id), token, teamId, playerUids);
    res.status(201).json({ ok: true, data: result });
  }),
);

matchRouter.post(
  '/:id/cancel-registration',
  asyncHandler(async (req, res) => {
    const reg = await import('../services/match_registration_service.js');
    const result = await reg.cancelMyRegistrationAny(req.session!.sub, String(req.params.id));
    res.json({ ok: true, data: result });
  }),
);

matchRouter.get(
  '/:id/registrations',
  asyncHandler(async (req, res) => {
    // Public: counts + confirmed team cards (no private info). Canceled/waitlist excluded.
    const match = await adminGetMatch(String(req.params.id));
    const regs = await listMatchRegistrations(match.id);
    res.json({
      ok: true,
      data: {
        confirmed: regs.confirmed.map((r) => ({
          id: r.id,
          teamId: r.teamId,
          teamIdCode: r.teamIdCode,
          teamName: r.teamName,
          playerCount: r.playerCount,
          roster: r.roster.map((p) => ({ uid: p.uid, username: p.username, ign: p.ign, avatar: p.avatar, role: p.role })),
        })),
        waitlistCount: regs.waitlisted.length,
        confirmedCount: regs.confirmed.length,
      },
    });
  }),
);

matchRouter.get(
  '/:id/eligibility',
  asyncHandler(async (req, res) => {
    const teamId = typeof req.query.teamId === 'string' && req.query.teamId.trim() ? req.query.teamId.trim() : undefined;
    const data = await getRegistrationEligibility(req.session!.sub, String(req.params.id), teamId);
    res.json({ ok: true, data });
  }),
);

/* ------------------------------------------------------------------ */
/* Credentials (released only, eligible teams only)                    */
/* ------------------------------------------------------------------ */

matchRouter.get(
  '/:id/credentials',
  asyncHandler(async (req, res) => {
    const data = await getMatchCredentialsForUser(req.session!.sub, String(req.params.id));
    res.json({ ok: true, data });
  }),
);

/* ------------------------------------------------------------------ */
/* Results, disputes                                                   */
/* ------------------------------------------------------------------ */

matchRouter.get(
  '/:id/result',
  asyncHandler(async (req, res) => {
    const result = await getPublicResult(String(req.params.id));
    res.json({ ok: true, data: { result } });
  }),
);

matchRouter.post(
  '/:id/disputes',
  reportLimiter,
  asyncHandler(async (req, res) => {
    const input = DisputeInputSchema.parse(req.body);
    const dispute = await submitDispute(
      req.session!.sub,
      req.session!.displayName ?? req.session!.email ?? 'Player',
      String(req.params.id),
      input,
    );
    res.status(201).json({ ok: true, data: { dispute } });
  }),
);

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

matchRouter.post(
  '/reports',
  reportLimiter,
  asyncHandler(async (req, res) => {
    const input = CreateReportSchema.parse(req.body);
    const report = await createReport(req.session!.sub, req.session!.displayName ?? req.session!.email ?? 'Player', input);
    res.status(201).json({ ok: true, data: { report } });
  }),
);

matchRouter.get(
  '/reports/mine',
  asyncHandler(async (req, res) => {
    const reports = await listMyReports(req.session!.sub);
    res.json({ ok: true, data: { reports } });
  }),
);

/* ------------------------------------------------------------------ */
/* Media upload (cover, gallery, video, result media, report evidence) */
/* ------------------------------------------------------------------ */

matchRouter.post(
  '/uploads',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new ApiError(400, 'file_required', 'Attach an image or video as `file`');
    const stored = await storeUpload(file, req);
    res.status(201).json({ ok: true, data: { attachment: stored } });
  }),
);

/* ------------------------------------------------------------------ */
/* My matches + metadata                                               */
/* ------------------------------------------------------------------ */

matchRouter.get(
  '/me/registered',
  asyncHandler(async (req, res) => {
    const regs = await listMyRegisteredMatches(req.session!.sub);
    res.json({ ok: true, data: { registrations: regs } });
  }),
);

matchRouter.get(
  '/meta/definitions',
  asyncHandler(async (_req, res) => {
    const defs = await getFieldDefinitions();
    // Only expose visible field definitions publicly (no hidden admin-only fields).
    res.json({
      ok: true,
      data: {
        version: defs.version,
        sections: defs.sections.filter((s) => s.isActive).map((s) => ({ id: s.id, title: s.title, description: s.description, order: s.order })),
        fields: defs.fields.filter((f) => f.visible).map((f) => ({ id: f.id, sectionId: f.sectionId, label: f.label, description: f.description, type: f.type, options: f.options, order: f.order })),
      },
    });
  }),
);

export { MatchStatusSchema };