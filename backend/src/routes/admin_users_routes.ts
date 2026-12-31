import { Router } from 'express';
import { z } from 'zod';

import { asyncHandler } from '../lib/async_handler.js';
import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import { deleteUserAccountEverywhere } from '../services/account_service.js';

export const adminUsersRouter = Router();
adminUsersRouter.use(requireSession, requireAdmin);

const ListQuerySchema = z
  .object({
    q: z.string().trim().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  })
  .strict();

function mapUser(id: string, d: FirebaseFirestore.DocumentData) {
  return {
    uid: id,
    email: String(d.email ?? ''),
    username: String(d.username ?? ''),
    realName: String(d.realName ?? d.displayName ?? ''),
    ign: String(d.ign ?? ''),
    gameUid: String(d.gameUid ?? ''),
    role: String(d.role ?? 'user'),
    avatar: String(d.profileImageUrl ?? d.photoUrl ?? ''),
    isActive: d.isActive !== false,
    profileCompleted: d.profileCompleted === true,
    createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : null,
  };
}

/** GET /api/admin/users?q= — search users by email, username, IGN or UID. */
adminUsersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = ListQuerySchema.parse({ q: req.query.q, limit: req.query.limit });
    const db = firestore();
    const limit = query.limit ?? 25;
    const q = (query.q ?? '').trim().toLowerCase();
    let users: ReturnType<typeof mapUser>[] = [];
    if (!q) {
      const snap = await db.collection('users').limit(limit).get();
      users = snap.docs.map((d) => mapUser(d.id, d.data()));
    } else {
      const results = new Map<string, ReturnType<typeof mapUser>>();
      const byUsername = await db.collection('users').where('username', '==', q).limit(5).get().catch(() => null);
      byUsername?.docs.forEach((d) => results.set(d.id, mapUser(d.id, d.data())));
      const byUid = await db.collection('users').where('gameUid', '==', q).limit(5).get().catch(() => null);
      byUid?.docs.forEach((d) => results.set(d.id, mapUser(d.id, d.data())));
      if (q.includes('@')) {
        const byEmail = await db.collection('users').where('email', '==', q).limit(5).get().catch(() => null);
        byEmail?.docs.forEach((d) => results.set(d.id, mapUser(d.id, d.data())));
      }
      // fallback scan for partial name/IGN/username matches
      if (results.size < limit) {
        const ps = await db.collection('playerSearch').where('keywords', 'array-contains', q).limit(limit).get().catch(() => null);
        const uids = ps ? ps.docs.map((d) => d.id) : [];
        if (uids.length > 0) {
          const docs = await db.getAll(...uids.map((u) => db.collection('users').doc(u))).catch(() => []);
          docs.forEach((d) => d.exists && results.set(d.id, mapUser(d.id, d.data() ?? {})));
        }
      }
      users = Array.from(results.values()).slice(0, limit);
    }
    res.json({ ok: true, data: { users } });
  }),
);

/* Admin role management routes must be declared before GET /:uid. */
const RoleAssignSchema = z
  .object({
    username: z.string().trim().min(1).max(64),
    role: z.enum(['user', 'moderator', 'admin']),
    reason: z.string().trim().max(200).default(''),
  })
  .strict();

/** GET /api/admin/users/admins — list admin & moderator accounts. */
adminUsersRouter.get(
  '/admins',
  asyncHandler(async (_req, res) => {
    const { listAdmins } = await import('../services/admin_roles.js');
    const admins = await listAdmins(true);
    res.json({ ok: true, data: { admins } });
  }),
);

/** GET /api/admin/users/role-changes — role change audit history. */
adminUsersRouter.get(
  '/role-changes',
  asyncHandler(async (req, res) => {
    const { listRoleChanges } = await import('../services/admin_roles.js');
    const limit = Number(req.query.limit ?? 100) || 100;
    const changes = await listRoleChanges(Math.max(1, Math.min(200, limit)));
    res.json({ ok: true, data: { changes } });
  }),
);

/**
 * POST /api/admin/users/roles — assign admin/moderator/user to a user by username.
 * Super-admin only (SUPER_ADMIN_EMAILS / PRIMARY_SUPER_ADMIN).
 */
adminUsersRouter.post(
  '/roles',
  asyncHandler(async (req, res) => {
    const { assignRole, isSuperAdmin } = await import('../services/admin_roles.js');
    const { writeAuditEntry } = await import('../services/esports_service.js');
    const input = RoleAssignSchema.parse(req.body ?? {});
    const actor = { uid: req.session!.sub, email: req.session!.email };
    if (!isSuperAdmin(actor)) throw new ApiError(403, 'forbidden', 'Only super admins can change admin roles.');
    const user = await assignRole(actor, input.username, input.role, input.reason);
    await writeAuditEntry({ uid: actor.uid, email: actor.email }, 'admin.role.assign', {
      targetId: user.uid,
      newState: { username: user.username, role: user.role },
      reason: input.reason,
    });
    res.json({ ok: true, data: { user } });
  }),
);

const DeleteBodySchema = z.object({ reason: z.string().trim().max(240).default('') }).strict().partial();

/** GET /api/admin/users/:uid — full account info + deletion status for one user. */
adminUsersRouter.get(
  '/:uid',
  asyncHandler(async (req, res) => {
    const uid = String(req.params.uid ?? '').trim();
    if (!uid) throw new ApiError(400, 'invalid_uid', 'User id is required');
    const db = firestore();
    const [userSnap, deletion] = await Promise.all([
      db.collection('users').doc(uid).get(),
      db.collection('accountDeletions').doc(uid).get().catch(() => null),
    ]);
    const deletionData = deletion?.exists ? deletion.data() ?? {} : null;
    res.json({
      ok: true,
      data: {
        user: userSnap.exists ? mapUser(uid, userSnap.data() ?? {}) : null,
        deletion: deletionData
          ? {
              status: 'completed',
              completedAt: typeof deletionData.completedAt === 'string' ? deletionData.completedAt : null,
              requestedBy: typeof deletionData.requestedBy === 'string' ? deletionData.requestedBy : null,
              actorEmail: typeof deletionData.actorEmail === 'string' ? deletionData.actorEmail : '',
              reason: typeof deletionData.reason === 'string' ? deletionData.reason : '',
              removed: (deletionData.removed ?? {}) as Record<string, number>,
            }
          : null,
      },
    });
  }),
);

/** DELETE /api/admin/users/:uid — permanently delete an account and all related data. */
adminUsersRouter.delete(
  '/:uid',
  asyncHandler(async (req, res) => {
    const uid = String(req.params.uid ?? '').trim();
    if (!uid) throw new ApiError(400, 'invalid_uid', 'User id is required');
    if (uid === req.session!.sub) throw new ApiError(400, 'cannot_delete_self', 'You cannot delete your own admin account here');
    const body = DeleteBodySchema.parse(req.body ?? {});
    const result = await deleteUserAccountEverywhere(uid, { uid: req.session!.sub, email: req.session!.email, role: req.session!.role }, body.reason ?? 'Deleted by admin');
    res.json({ ok: true, data: result });
  }),
);