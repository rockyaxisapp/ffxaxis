import { firestore } from '../lib/firebase.js';

/**
 * Team + match participation summary for a player (used on public profile pages).
 * Reuses the existing Team System (`esportsTeams`, `esportsTeamMembers`,
 * `esportsTeamCategories`) and match registrations. No new collections.
 */
export interface PlayerTeamSummary {
  teamId: string;
  teamIdCode: string;
  teamName: string;
  teamBio: string;
  categoryId: string;
  categoryName: string;
  ranking: number | null;
  role: 'leader' | 'member';
  memberCount: number;
  members: { uid: string; username: string; ign: string; avatar: string; role: string }[];
  /** Number of matches the user has joined across all competition types (confirmed/waitlisted/pending). */
  matchesPlayed: number;
  /** Matches completed (match status success with a published winner). */
  matchesCompleted: number;
}

export async function getPlayerTeamSummary(uid: string): Promise<PlayerTeamSummary | null> {
  const db = firestore();
  const pointer = await db.collection('esportsUserTeam').doc(uid).get();
  let teamId = pointer.exists ? String(pointer.data()?.teamId ?? '') : '';
  let role: 'leader' | 'member' = pointer.exists && pointer.data()?.role === 'leader' ? 'leader' : 'member';
  if (!teamId) {
    const mem = await db.collection('esportsTeamMembers').where('uid', '==', uid).where('status', '==', 'active').limit(1).get();
    if (mem.empty) return null;
    teamId = String(mem.docs[0]!.data().teamId ?? '');
    role = mem.docs[0]!.data().role === 'leader' ? 'leader' : 'member';
  }
  const teamDoc = await db.collection('esportsTeams').doc(teamId).get();
  if (!teamDoc.exists || teamDoc.data()?.status === 'deleted') return null;
  const team = teamDoc.data() ?? {};

  const membersSnap = await db.collection('esportsTeamMembers').where('teamId', '==', teamId).get();
  const active = membersSnap.docs.map((d) => d.data()).filter((m) => m.status === 'active');
  const memberUids = active.map((m) => String(m.uid ?? '')).filter(Boolean);
  const userDocs = memberUids.length
    ? await db.getAll(...memberUids.map((u) => db.collection('users').doc(u))).catch(() => [])
    : [];
  const byId = new Map(userDocs.map((d) => [d.id, d.data() ?? {}]));
  const members = active.map((m) => {
    const u = byId.get(String(m.uid ?? '')) ?? {};
    return {
      uid: String(m.uid ?? ''),
      username: String(u.username ?? ''),
      ign: String(u.ign ?? ''),
      avatar: String(u.profileImageUrl ?? u.photoUrl ?? ''),
      role: m.role === 'leader' ? 'leader' : 'member',
    };
  });
  const myRole = active.find((m) => String(m.uid) === uid)?.role === 'leader' ? 'leader' : role;

  // Matches played (registrations where the user is leader/member/uid).
  let matchesPlayed = 0;
  let matchesCompleted = 0;
  try {
    const [byLeader, byUid, byRoster] = await Promise.all([
      db.collection('matchRegistrations').where('leaderUid', '==', uid).get().catch(() => null),
      db.collection('matchRegistrations').where('uid', '==', uid).get().catch(() => null),
      db.collection('matchRegistrations').where('rosterUids', 'array-contains', uid).get().catch(() => null),
    ]);
    const regs = new Map<string, string>(); // matchId -> status
    const consider = (docs: FirebaseFirestore.QueryDocumentSnapshot[] | undefined) => {
      docs?.forEach((doc) => {
        const s = String(doc.data().status ?? '');
        if (!['confirmed', 'waitlisted', 'pending'].includes(s)) return;
        regs.set(doc.id, String(doc.data().matchId ?? ''));
      });
    };
    consider(byLeader?.docs);
    consider(byUid?.docs);
    consider(byRoster?.docs);
    const matchIds = Array.from(new Set(Array.from(regs.values()).filter(Boolean)));
    matchesPlayed = matchIds.length;
    if (matchIds.length > 0) {
      const matchDocs = await db.getAll(...matchIds.slice(0, 100).map((id) => db.collection('esportsMatches').doc(id))).catch(() => []);
      matchesCompleted = matchDocs.filter((d) => d.exists && String(d.data()?.status ?? '') === 'success').length;
    }
  } catch {
    // best effort
  }

  return {
    teamId,
    teamIdCode: String(team.teamIdCode ?? ''),
    teamName: String(team.name ?? ''),
    teamBio: String(team.bio ?? ''),
    categoryId: String(team.categoryId ?? ''),
    categoryName: String(team.categoryName ?? ''),
    ranking: typeof team.ranking === 'number' ? team.ranking : null,
    role: myRole,
    memberCount: active.length,
    members,
    matchesPlayed,
    matchesCompleted,
  };
}