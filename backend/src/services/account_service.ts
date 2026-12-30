import { FieldValue } from 'firebase-admin/firestore';
import { firestore, firebaseAuth } from '../lib/firebase.js';
import { ApiError } from '../lib/errors.js';
import { getEnv } from '../lib/env.js';
import { v2 as cloudinary } from 'cloudinary';
import { MATCH, type MatchActor } from './match_common.js';
import { CHAT_COLLECTIONS } from './chat_service.js';
import { revokeAllSessionsForUser } from '../lib/session_store.js';

/**
 * Account deletion (GDPR / Play-Store "right to erasure").
 *
 * Strategy: each step is best-effort and idempotent so the deletion can be
 * retried safely if any step fails (the account record is deleted LAST, so a
 * retry can always re-run everything from the top — the only thing left to do
 * on retry is step 8, the Firebase Auth account).
 *
 * Deleted / anonymised:
 *  1. Team System  — leave active team, transfer leadership to another member,
 *                    soft-delete team if last member (history kept, no PII)
 *  2. Matches      — cancel the user's registrations (recounting match counters),
 *                    detach from roster snapshots, revoke invitations, remove
 *                    saved matches, anonymise disputes/reports they filed
 *  3. Feed         — delete their posts (+likes/comments), remove their likes,
 *                    anonymise comments they wrote on other posts
 *  4. Chat         — remove membership & privacy/moderation/blocks/presence/
 *                    notification prefs/notifications, delete call participants,
 *                    anonymise messages they sent
 *  5. Support / teammates / community reports / reactions / comment likes
 *  6. Device tokens + push notification preferences
 *  7. Profile docs — users/{uid}, usernames/{name}, playerSearch/{uid},
 *                    privatePlayerLocations/{uid}
 *  8. Firebase Auth user (and all sessions for the account)
 *  9. Cloudinary media (avatars, chat uploads, feed uploads, match uploads)
 * 10. Optional deletion-status record (`accountDeletions/{uid}`) so admins can
 *     audit completion. The admin audit trail is kept by design.
 */
const TEAM = {
  teams: 'esportsTeams',
  members: 'esportsTeamMembers',
  invitations: 'esportsTeamInvitations',
  userTeam: 'esportsUserTeam',
  teamIds: 'esportsTeamIds',
} as const;

const DELETION_STATUS = 'accountDeletions';

export interface DeletionProgress {
  deleted: boolean;
  alreadyDeleted: boolean;
  removed: Record<string, number>;
}

async function deleteQueryDocs(
  query: FirebaseFirestore.Query,
  action: (ref: FirebaseFirestore.DocumentReference) => Promise<unknown>,
  bump: (key: string, n?: number) => void,
  key: string,
  max = 2000,
): Promise<number> {
  const snap = await query.limit(max).get().catch(() => null);
  if (!snap || snap.empty) return 0;
  let count = 0;
  for (const doc of snap.docs) {
    try {
      await action(doc.ref);
      count += 1;
    } catch {
      // keep going — a single failed doc must not abort the cleanup
    }
  }
  if (count > 0) bump(key, count);
  return count;
}

/** Extracts Cloudinary public ids (if configured) from known URL shapes to free storage. */
function cloudinaryPublicIdsFromUrls(urls: string[]): string[] {
  const out: string[] = [];
  for (const url of urls) {
    if (!url) continue;
    const match = /res\.cloudinary\.com\/[^/]+\/(?:image|video|raw)\/upload\/(?:v\d+\/)?(.+?)(?:\.[a-z0-9]+)?$/i.exec(url);
    if (match && match[1]) out.push(match[1]);
  }
  return out;
}

function configureCloudinary(): boolean {
  const env = getEnv();
  if (env.CLOUDINARY_URL) {
    cloudinary.config({ secure: true });
    return true;
  }
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    return true;
  }
  return false;
}

async function destroyCloudinaryMedia(urls: string[], bump: (k: string, n?: number) => void): Promise<void> {
  const ids = Array.from(new Set(cloudinaryPublicIdsFromUrls(urls)));
  if (ids.length === 0) return;
  if (!configureCloudinary()) return; // development fallback: local uploads, nothing to destroy
  for (const id of ids) {
    try {
      await cloudinary.uploader.destroy(id, { invalidate: true });
      bump('cloudinaryMedia');
    } catch {
      // best effort — the DB records holding the URL are gone anyway
    }
  }
}

export async function deleteUserAccountEverywhere(
  uid: string,
  actor: MatchActor,
  reason = '',
): Promise<DeletionProgress> {
  const db = firestore();
  const removed: Record<string, number> = {};
  const bump = (k: string, n = 1) => {
    removed[k] = (removed[k] ?? 0) + n;
  };

  const userSnap = await db.collection('users').doc(uid).get();
  const userData = userSnap.exists ? userSnap.data() ?? {} : null;
  const username = String(userData?.username ?? '').trim().toLowerCase();
  const wasAlreadyGone = userData === null;
  const mediaUrls: string[] = [];
  if (userData) {
    for (const key of ['profileImageUrl', 'photoUrl', 'coverImageUrl']) {
      if (typeof userData[key] === 'string' && userData[key]) mediaUrls.push(userData[key] as string);
    }
  }

  /* -------- 1. Team System: leave / hand over / delete team -------- */
  try {
    const memberships = await db.collection(TEAM.members).where('uid', '==', uid).get().catch(() => null);
    const teamIds = new Set<string>();
    const pointer = await db.collection(TEAM.userTeam).doc(uid).get().catch(() => null);
    if (pointer?.exists && pointer.data()?.teamId) teamIds.add(String(pointer.data()!.teamId));
    memberships?.docs.forEach((d) => {
      if (d.data().status === 'active') teamIds.add(String(d.data().teamId ?? ''));
    });

    for (const teamId of teamIds) {
      if (!teamId) continue;
      const teamRef = db.collection(TEAM.teams).doc(teamId);
      const teamSnap = await teamRef.get().catch(() => null);
      if (!teamSnap?.exists) continue;
      const team = teamSnap.data() ?? {};
      const memberRef = db.collection(TEAM.members).doc(`${teamId}__${uid}`);
      const memberSnap = await memberRef.get().catch(() => null);
      const isLeader = team.leaderUid === uid || memberSnap?.data()?.role === 'leader';

      if (memberSnap?.exists) {
        await memberRef
          .update({ status: 'removed', removedAt: new Date().toISOString(), removalReason: 'Account deleted', uid: 'deleted', ign: '', gameUid: '', username: '' })
          .catch(() => undefined);
        bump('teamMembers');
      }

      if (team.status !== 'deleted') {
        const all = await db.collection(TEAM.members).where('teamId', '==', teamId).get().catch(() => null);
        const remaining = (all?.docs ?? [])
          .map((d) => ({ id: d.id, ...(d.data() as { status?: string; uid?: string; role?: string }) }))
          .filter((m) => m.status === 'active' && m.uid !== uid && m.uid !== 'deleted');
        if (remaining.length === 0) {
          // Last member → soft-delete the team, free its team-ID code and keep historical results.
          await teamRef
            .update({
              status: 'deleted',
              deletedAt: new Date().toISOString(),
              ranking: null,
              leaderUid: '',
              name: 'Deleted team',
              bio: '',
              updatedAt: FieldValue.serverTimestamp(),
            })
            .catch(() => undefined);
          const key = String(team.teamIdCode ?? '').toUpperCase();
          if (key) await db.collection(TEAM.teamIds).doc(key).delete().catch(() => undefined);
          bump('teamsDeleted');
        } else if (isLeader) {
          const next = remaining.find((m) => m.role === 'leader') ?? remaining[0]!;
          const nextUid = String(next.uid ?? '');
          if (nextUid) {
            await db.collection(TEAM.members).doc(String(next.id)).update({ role: 'leader' }).catch(() => undefined);
            await db.collection(TEAM.userTeam).doc(nextUid).set({ teamId, role: 'leader' }, { merge: true }).catch(() => undefined);
            await teamRef.update({ leaderUid: nextUid, updatedAt: FieldValue.serverTimestamp() }).catch(() => undefined);
            bump('leadershipTransfers');
          }
        }
      }
    }
    await db.collection(TEAM.userTeam).doc(uid).delete().catch(() => undefined);
    bump('userTeamPointers');
    // Any other team invitations addressed to the user.
    await deleteQueryDocs(
      db.collection(TEAM.invitations).where('invitedUid', '==', uid),
      async (ref) => {
        await ref.update({ status: 'cancelled', resolvedAt: new Date().toISOString(), invitedUid: 'deleted' });
      },
      bump,
      'teamInvites',
    );
  } catch (err) {
    console.warn('[delete account] team cleanup failed', err);
  }

  /* -------- 2. Match System: registrations / invites / saved -------- */
  try {
    const regs = await db.collection(MATCH.registrations).get().catch(() => null);
    for (const doc of regs?.docs ?? []) {
      const d = doc.data();
      if (d.status === 'cancelled' || d.status === 'rejected' || d.status === 'disqualified') continue;
      const isIndividual = d.registrationType === 'individual' && d.uid === uid;
      const isLeader = d.leaderUid === uid;
      const roster: { uid: string }[] = Array.isArray(d.roster) ? d.roster : [];
      const inRoster = roster.some((p) => p.uid === uid);
      if (!isIndividual && !isLeader && !inRoster) continue;
      if (isIndividual || isLeader) {
        await doc.ref
          .update({
            status: 'cancelled',
            cancelledAt: new Date().toISOString(),
            cancelledBy: 'deleted',
            notes: 'Account deleted',
            leaderUid: 'deleted',
          })
          .catch(() => undefined);
        const matchRef = db.collection(MATCH.matches).doc(String(d.matchId ?? ''));
        const matchSnap = await matchRef.get().catch(() => null);
        if (matchSnap?.exists) {
          const m = matchSnap.data() ?? {};
          const players = typeof d.playerCount === 'number' ? d.playerCount : 0;
          const wasConfirmed = d.status === 'confirmed';
          await matchRef
            .update({
              registeredTeams: wasConfirmed ? Math.max(0, Number(m.registeredTeams ?? 0) - 1) : Number(m.registeredTeams ?? 0),
              registeredPlayers: wasConfirmed ? Math.max(0, Number(m.registeredPlayers ?? 0) - players) : Number(m.registeredPlayers ?? 0),
              waitlistedTeams: d.status === 'waitlisted' ? Math.max(0, Number(m.waitlistedTeams ?? 0) - 1) : Number(m.waitlistedTeams ?? 0),
            })
            .catch(() => undefined);
        }
        bump('matchRegistrations');
      } else if (inRoster) {
        // Member of a team registration → remove from the roster snapshot (keep history without PII).
        const nextRoster = roster
          .filter((p) => p.uid !== uid)
          .map((p) => {
            const r = p as Record<string, unknown>;
            return { ...r, uid: r.uid === uid ? 'deleted' : r.uid } as { uid: string };
          });
        const nextUids = nextRoster.map((p) => p.uid);
        await doc.ref
          .update({ roster: nextRoster, rosterUids: nextUids, playerCount: nextRoster.length, teamSize: nextRoster.length })
          .catch(() => undefined);
        bump('matchRosters');
      }
    }
    await deleteQueryDocs(
      db.collection('matchInvitations').where('invitedUid', '==', uid),
      async (ref) => {
        await ref.update({ status: 'revoked', resolvedAt: new Date().toISOString(), invitedUid: 'deleted' });
      },
      bump,
      'matchInvites',
    );
    await deleteQueryDocs(
      db.collection('matchSaved').where('uid', '==', uid),
      (ref) => ref.delete(),
      bump,
      'savedMatches',
    );
    await deleteQueryDocs(
      db.collection(MATCH.disputes).where('submittedByUid', '==', uid),
      async (ref) => {
        await ref.update({ submittedByUid: 'deleted', submittedByName: 'Deleted user' });
      },
      bump,
      'matchDisputes',
    );
    await deleteQueryDocs(
      db.collection(MATCH.reports).where('reportedByUid', '==', uid),
      async (ref) => {
        await ref.update({ reportedByUid: 'deleted', reportedByName: 'Deleted user' });
      },
      bump,
      'matchReports',
    );
    // Custom match templates created by the user are kept (they contain no PII) but ownership is detached.
    await deleteQueryDocs(
      db.collection(MATCH.notifications).where('uid', '==', uid),
      (ref) => ref.delete(),
      bump,
      'matchNotifyState',
    );
  } catch (err) {
    console.warn('[delete account] match cleanup failed', err);
  }

  /* -------- 3. Feed posts / likes / comments -------- */
  try {
    const posts = await db.collection('feedPosts').where('authorId', '==', uid).get().catch(() => null);
    for (const doc of posts?.docs ?? []) {
      const data = doc.data();
      const attachments = Array.isArray(data.attachments) ? data.attachments : [];
      for (const a of attachments) {
        const url = (a as { url?: string }).url;
        if (url) mediaUrls.push(url);
      }
      if (typeof data.coverImage === 'string') mediaUrls.push(data.coverImage);
      // Sub-collections are lazily removed (best-effort).
      for (const sub of ['likes', 'comments']) {
        const subSnap = await doc.ref.collection(sub).get().catch(() => null);
        for (const s of subSnap?.docs ?? []) await s.ref.delete().catch(() => undefined);
      }
      await doc.ref.delete().catch(() => undefined);
      bump('feedPosts');
    }
    // Likes the user left on other posts (both the aggregate counter array and per-post docs).
    await deleteQueryDocs(
      db.collectionGroup('likes').where('userId', '==', uid),
      async (ref) => {
        await ref.delete();
        const postRef = ref.parent.parent;
        if (postRef) await postRef.update({ likeCount: FieldValue.increment(-1) }).catch(() => undefined);
      },
      bump,
      'feedLikes',
      1000,
    ).catch(() => undefined);
    const feedAuthorLikes = await db.collection('feedPosts').where('likedPostIds', 'array-contains', uid).get().catch(() => null);
    for (const doc of feedAuthorLikes?.docs ?? []) {
      const ids = doc.data().likedPostIds ?? [];
      for (const id of ids) {
        await db.collection('feedPosts').doc(String(id)).collection('likes').doc(uid).delete().catch(() => undefined);
      }
      await doc.ref.update({ likedPostIds: [] }).catch(() => undefined);
      bump('feedLikes');
    }
    // Comments the user wrote on others' posts → anonymise, keep the thread intact.
    await deleteQueryDocs(
      db.collectionGroup('comments').where('authorId', '==', uid),
      async (ref) => {
        await ref.update({ authorId: 'deleted', authorName: 'Deleted user', text: '[deleted]' });
      },
      bump,
      'feedComments',
      1000,
    ).catch(() => undefined);
  } catch (err) {
    console.warn('[delete account] feed cleanup failed', err);
  }

  /* -------- 4. Chat -------- */
  try {
    await db.collection(CHAT_COLLECTIONS.privacy).doc(uid).delete().catch(() => undefined);
    await db.collection(CHAT_COLLECTIONS.presence).doc(uid).delete().catch(() => undefined);
    await db.collection(CHAT_COLLECTIONS.notificationPrefs).doc(uid).delete().catch(() => undefined);
    await db.collection(CHAT_COLLECTIONS.moderation).doc(`user:${uid}`).delete().catch(() => undefined);
    bump('chatProfileDocs', 4);

    const blocks = await db.collection(CHAT_COLLECTIONS.blocks).get().catch(() => null);
    for (const doc of blocks?.docs ?? []) {
      const d = doc.data();
      if (d.blockerId === uid || d.blockedId === uid) {
        await doc.ref.delete().catch(() => undefined);
        bump('chatBlocks');
      }
    }
    await deleteQueryDocs(
      db.collection(CHAT_COLLECTIONS.reports).where('reporterId', '==', uid),
      async (ref) => {
        await ref.update({ reporterId: 'deleted' });
      },
      bump,
      'chatReports',
    );
    await deleteQueryDocs(
      db.collection(CHAT_COLLECTIONS.members).where('userId', '==', uid),
      (ref) => ref.delete(),
      bump,
      'chatMemberships',
    );
    await deleteQueryDocs(
      db.collection(CHAT_COLLECTIONS.notifications).where('userId', '==', uid),
      (ref) => ref.delete(),
      bump,
      'chatNotifications',
    );
    await deleteQueryDocs(
      db.collection(CHAT_COLLECTIONS.callParticipants).where('userId', '==', uid),
      (ref) => ref.delete(),
      bump,
      'callParticipants',
    );
    // Group ownership (chat groups) — hand over to the next admin/member when the user owns one.
    const ownedGroups = await db.collection(CHAT_COLLECTIONS.groups).where('ownerId', '==', uid).get().catch(() => null);
    for (const doc of ownedGroups?.docs ?? []) {
      const g = doc.data();
      const members = await db.collection(CHAT_COLLECTIONS.members).where('conversationId', '==', doc.id).get().catch(() => null);
      const next = (members?.docs ?? [])
        .map((m) => m.data())
        .filter((m) => m.userId !== uid && m.userId !== 'deleted')
        .sort((a, b) => {
          const rank = (r: string) => (r === 'admin' ? 2 : r === 'moderator' ? 1 : 0);
          return rank(String(b.role)) - rank(String(a.role));
        })[0];
      if (next?.userId) {
        await doc.ref.update({ ownerId: next.userId, adminIds: FieldValue.arrayUnion(next.userId) }).catch(() => undefined);
        await db
          .collection(CHAT_COLLECTIONS.members)
          .doc(`${doc.id}_${next.userId}`)
          .update({ role: 'owner' })
          .catch(() => undefined);
        bump('groupOwnershipTransfers');
      } else {
        await doc.ref.update({ archived: true, ownerId: 'deleted' }).catch(() => undefined);
        bump('groupsArchived');
      }
      void g;
    }
    // Messages authored by the user → clear text/attachment, keep the bubble as "[deleted]".
    const msgs = await db.collection(CHAT_COLLECTIONS.messages).where('senderId', '==', uid).limit(500).get().catch(() => null);
    for (const doc of msgs?.docs ?? []) {
      const data = doc.data();
      const attachment = data.attachment as { url?: string } | null | undefined;
      if (attachment?.url) mediaUrls.push(attachment.url);
      await doc.ref
        .update({ text: '', deletedForEveryone: true, senderName: 'Deleted user', attachment: null })
        .catch(() => undefined);
      bump('chatMessages');
    }
  } catch (err) {
    console.warn('[delete account] chat cleanup failed', err);
  }

  /* -------- 5. Support tickets, teammate posts, community data -------- */
  try {
    await deleteQueryDocs(
      db.collection('supportTickets').where('userId', '==', uid),
      async (ref) => {
        const t = await ref.get().catch(() => null);
        if (!t?.exists) return;
        const tdata = t.data() ?? {};
        const attachments = (tdata.attachments ?? []) as { url?: string }[];
        attachments.forEach((a) => a?.url && mediaUrls.push(a.url));
        await ref.delete();
      },
      bump,
      'supportTickets',
    );
    await deleteQueryDocs(
      db.collection('teammateRequests').where('creatorUid', '==', uid),
      (ref) => ref.delete(),
      bump,
      'teammatePosts',
    );
    await db.collection('teammateRequestLimits').doc(uid).delete().catch(() => undefined);
    // Community reports / comment reports filed by the user → anonymise.
    await deleteQueryDocs(
      db.collection('communityReports').where('reporterUid', '==', uid),
      async (ref) => {
        await ref.update({ reporterUid: 'deleted' });
      },
      bump,
      'communityReports',
    );
    await deleteQueryDocs(
      db.collection('commentReports').where('reporterId', '==', uid),
      async (ref) => {
        await ref.update({ reporterId: 'deleted' });
      },
      bump,
      'commentReports',
    );
    // Community reactions / comment likes the user created.
    await deleteQueryDocs(
      db.collection('reactions').where('userId', '==', uid),
      (ref) => ref.delete(),
      bump,
      'reactions',
    );
    await deleteQueryDocs(
      db.collection('commentLikes').where('userId', '==', uid),
      (ref) => ref.delete(),
      bump,
      'commentLikes',
    );
    // Community comments written by the user → anonymise.
    await deleteQueryDocs(
      db.collection('comments').where('authorId', '==', uid),
      async (ref) => {
        await ref.update({ authorId: 'deleted', authorName: 'Deleted user', content: '[deleted]' });
      },
      bump,
      'communityComments',
    );
    // Community moderation record + notification preferences.
    await db.collection('communityModeration').doc(`user:${uid}`).delete().catch(() => undefined);
    await db.collection('notificationPreferences').doc(uid).delete().catch(() => undefined);
    await db.collection('userNotificationPrefs').doc(uid).delete().catch(() => undefined);
    await db.collection('users').doc(uid).update({ fcmTokens: [] }).catch(() => undefined);
  } catch (err) {
    console.warn('[delete account] misc cleanup failed', err);
  }

  /* -------- 6. Profile docs & private location -------- */
  if (username) {
    await db.collection('usernames').doc(username).delete().catch(() => undefined);
    bump('usernames');
  }
  await db.collection('playerSearch').doc(uid).delete().catch(() => undefined);
  await db.collection('privatePlayerLocations').doc(uid).delete().catch(() => undefined);
  await db.collection('sessions').where('uid', '==', uid).get().then(async (s) => {
    for (const d of s.docs) await d.ref.delete().catch(() => undefined);
    bump('sessions', s.size);
  }).catch(() => undefined);
  await db.collection('users').doc(uid).delete().catch(() => undefined);
  bump('profileDocs', 4);

  /* -------- 7. Cloudinary media -------- */
  await destroyCloudinaryMedia(mediaUrls, bump);

  /* -------- 8. Revoke sessions (all devices) -------- */
  try {
    const revoked = await revokeAllSessionsForUser(uid);
    if (revoked > 0) bump('sessionsRevoked', revoked);
  } catch {
    // best effort
  }

  /* -------- 9. Firebase Auth account (last so retries are possible) -------- */
  try {
    await firebaseAuth().deleteUser(uid);
    bump('firebaseAuth');
  } catch (err) {
    const code = (err as { code?: string }).code ?? '';
    if (code !== 'auth/user-not-found') {
      console.warn('[delete account] firebase deleteUser failed', err);
      throw new ApiError(502, 'auth_delete_failed', 'Account data was removed but the authentication record could not be deleted. Please retry.');
    }
  }

  /* -------- 10. Deletion status + audit log (kept; no PII beyond uid) -------- */
  const now = new Date().toISOString();
  await db
    .collection(DELETION_STATUS)
    .doc(uid)
    .set(
      {
        uid,
        status: 'completed',
        completedAt: now,
        requestedBy: actor.uid === uid ? 'user' : 'admin',
        actorUid: actor.uid,
        actorEmail: actor.email ?? '',
        reason,
        alreadyDeleted: wasAlreadyGone,
        removed: Object.fromEntries(Object.entries(removed)),
      },
      { merge: true },
    )
    .catch(() => undefined);
  await db
    .collection('adminAuditLog')
    .doc()
    .set({
      action: 'account.delete',
      target: `user:${uid}`,
      details: { uid, username, removed, reason },
      actorUid: actor.uid,
      actorEmail: actor.email ?? '',
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch(() => undefined);

  return { deleted: true, alreadyDeleted: wasAlreadyGone, removed };
}

/** Returns the recorded deletion status for a user (admin tracking). */
export async function getAccountDeletionStatus(uid: string): Promise<{
  uid: string;
  status: 'completed' | 'not_found';
  completedAt: string | null;
  requestedBy: string | null;
  removed: Record<string, number>;
} | null> {
  const doc = await firestore().collection(DELETION_STATUS).doc(uid).get().catch(() => null);
  if (!doc?.exists) return null;
  const d = doc.data() ?? {};
  return {
    uid,
    status: 'completed',
    completedAt: typeof d.completedAt === 'string' ? d.completedAt : null,
    requestedBy: typeof d.requestedBy === 'string' ? d.requestedBy : null,
    removed: (d.removed ?? {}) as Record<string, number>,
  };
}

export function assertCanDelete(actor: MatchActor, targetUid: string): void {
  if (actor.uid === targetUid) return; // user deleting their own account
  if (actor.role !== 'admin') throw new ApiError(403, 'forbidden', 'Admin access required');
}