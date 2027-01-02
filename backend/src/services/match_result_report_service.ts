import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { notifyUser } from '../realtime/chat_gateway.js';
import { sendCommunityNotification } from './community_notifications.js';
import { getPublicPlayerProfile } from './player_search.js';
import {
  MATCH,
  assertAdminOrOwner,
  db,
  decodeCursor,
  encodeCursor,
  num,
  str,
  toIso,
  writeMatchAudit,
  type MatchActor,
} from './match_common.js';
import { getMatchView, type MatchView } from './match_service.js';
import { listMatchRegistrations, type RegistrationView } from './match_registration_service.js';
import type { z } from 'zod';
import type {
  CreateReportSchema,
  DisputeDecisionSchema,
  DisputeInputSchema,
  MatchResultInputSchema,
  ReportAdminPatchSchema,
} from '../schemas/match_schemas.js';

type MatchResultInput = z.infer<typeof MatchResultInputSchema>;
type DisputeInput = z.infer<typeof DisputeInputSchema>;
type DisputeDecision = z.infer<typeof DisputeDecisionSchema>;
type CreateReportInput = z.infer<typeof CreateReportSchema>;
type ReportAdminPatch = z.infer<typeof ReportAdminPatchSchema>;

function notify(uid: string, title: string, body: string, matchId = ''): void {
  notifyUser(uid, { type: 'match', event: 'notification', title, body, matchId });
  void (async () => {
    try {
      const prefs = await import('./notification_prefs.js');
      const category = prefs.matchNotificationCategory('result', title, 'esports');
      await prefs.sendPushToUser(uid, {
        title,
        body,
        category,
        channel: 'matches',
        data: { type: 'match', matchId, event: 'notification' },
      });
    } catch {
      // best-effort
    }
  })();
}

/* ------------------------------------------------------------------ */
/* Winner display view                                                 */
/* ------------------------------------------------------------------ */

export interface WinnerDetailView {
  teamId: string;
  teamIdCode: string;
  title: string;
  teamName: string;
  teamImage: string;
  leaderName: string;
  leaderImage: string;
  description: string;
  verified: boolean;
  publishedAt: string | null;
}

export interface MatchResultView {
  id: string;
  matchId: string;
  status: 'draft' | 'pending_verification' | 'verified' | 'published' | 'disputed' | 'unpublished';
  winner: WinnerDetailView | null;
  runnerUp: { teamId: string; teamName: string; teamIdCode: string } | null;
  thirdPlace: { teamId: string; teamName: string; teamIdCode: string } | null;
  notes: string;
  media: { url: string; kind: 'image' | 'video'; caption: string }[];
  disputeWindowHours: number | null;
  disputeDeadline: string | null;
  verifiedBy: string;
  verifiedAt: string | null;
  publishedBy: string;
  publishedAt: string | null;
  updatedAt: string | null;
}

/** Resolves team display fields from the existing Team System (for the winner picker). */
async function teamDisplay(teamId: string): Promise<{
  teamIdCode: string;
  teamName: string;
  teamImage: string;
  leaderName: string;
  leaderImage: string;
} | null> {
  const d = db();
  const teamDoc = await d.collection('esportsTeams').doc(teamId).get();
  if (!teamDoc.exists) return null;
  const team = teamDoc.data() ?? {};
  const leaderUid = str(team.leaderUid);
  const leader = leaderUid ? await getPublicPlayerProfile(leaderUid).catch(() => null) : null;
  // Team image: no dedicated team image exists in the Team System → use leader avatar as the team image.
  const membersSnap = await d.collection('esportsTeamMembers').where('teamId', '==', teamId).where('status', '==', 'active').limit(1).get();
  const leaderAvatarFromRoster = membersSnap.docs[0]?.data()?.avatar ?? '';
  void leaderAvatarFromRoster;
  return {
    teamIdCode: str(team.teamIdCode),
    teamName: str(team.name),
    teamImage: leader?.avatar ?? '',
    leaderName: leader?.username ?? '',
    leaderImage: leader?.avatar ?? '',
  };
}

function mapResult(id: string, data: FirebaseFirestore.DocumentData): MatchResultView {
  const status = ['draft', 'pending_verification', 'verified', 'published', 'disputed', 'unpublished'].includes(str(data.status))
    ? (str(data.status) as MatchResultView['status'])
    : 'draft';
  const w = data.winner as Record<string, unknown> | null | undefined;
  return {
    id,
    matchId: str(data.matchId),
    status,
    winner: w
      ? {
        teamId: str(w.teamId),
        teamIdCode: str(w.teamIdCode),
        title: str(w.title, 'Champion'),
        teamName: str(w.teamName),
        teamImage: str(w.teamImage),
        leaderName: str(w.leaderName),
        leaderImage: str(w.leaderImage),
        description: str(w.description),
        verified: data.status === 'verified' || data.status === 'published' || status === 'verified' || status === 'published',
        publishedAt: toIso(data.publishedAt),
      }
      : null,
    runnerUp: data.runnerUp ? (data.runnerUp as MatchResultView['runnerUp']) : null,
    thirdPlace: data.thirdPlace ? (data.thirdPlace as MatchResultView['thirdPlace']) : null,
    notes: str(data.notes),
    media: Array.isArray(data.media) ? (data.media as MatchResultView['media']) : [],
    disputeWindowHours: num(data.disputeWindowHours),
    disputeDeadline: toIso(data.disputeDeadline),
    verifiedBy: str(data.verifiedBy),
    verifiedAt: toIso(data.verifiedAt),
    publishedBy: str(data.publishedBy),
    publishedAt: toIso(data.publishedAt),
    updatedAt: toIso(data.updatedAt),
  };
}

async function getResultDoc(matchId: string) {
  return db().collection(MATCH.results).doc(matchId).get();
}

export async function adminGetResult(matchId: string): Promise<MatchResultView | null> {
  const doc = await getResultDoc(matchId);
  if (!doc.exists) return null;
  return mapResult(doc.id, doc.data() ?? {});
}

/** Admin: create/update a draft result. Winner is resolved from the Team System at save time. */
export async function adminSaveResult(actor: MatchActor, matchId: string, input: MatchResultInput): Promise<MatchResultView> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  assertAdminOrOwner(actor, match as unknown as { ownerUid?: unknown; createdByUid?: unknown; classification?: unknown });
  const ref = db().collection(MATCH.results).doc(matchId);
  const existing = await ref.get();
  const prev = existing.exists ? mapResult(matchId, existing.data() ?? {}) : null;
  if (prev && (prev.status === 'verified' || prev.status === 'published')) {
    throw new ApiError(409, 'result_already_verified', 'Unpublish or reset the result before editing it.');
  }
  let winner: WinnerDetailView | null = null;
  if (input.winner) {
    if (input.winner.teamId) {
      const display = await teamDisplay(input.winner.teamId);
      if (!display) throw new ApiError(404, 'winner_team_not_found', 'The selected winning team was not found in the Team System.');
      winner = {
        teamId: input.winner.teamId,
        teamIdCode: display.teamIdCode,
        title: input.winner.title || 'Champion',
        teamName: input.winner.customTeamName || display.teamName,
        teamImage: input.winner.customTeamImage || display.teamImage,
        leaderName: input.winner.customLeaderName || display.leaderName,
        leaderImage: display.leaderImage,
        description: input.winner.description,
        verified: false,
        publishedAt: null,
      };
    } else if (input.winner.winnerUid || input.winner.winnerName || input.winner.customTeamName) {
      // Solo / individual winner (no team): use the provided name/uid + optional custom image.
      const name = input.winner.winnerName || input.winner.customTeamName || 'Winner';
      winner = {
        teamId: '',
        teamIdCode: '',
        title: input.winner.title || 'Champion',
        teamName: name,
        teamImage: input.winner.customTeamImage || '',
        leaderName: name,
        leaderImage: '',
        description: input.winner.description,
        verified: false,
        publishedAt: null,
      } as WinnerDetailView;
    }
  }
  const runnerUp = input.runnerUpTeamId ? await teamDisplay(input.runnerUpTeamId).then((d) => (d ? { teamId: input.runnerUpTeamId, ...d } : null)) : null;
  const thirdPlace = input.thirdPlaceTeamId ? await teamDisplay(input.thirdPlaceTeamId).then((d) => (d ? { teamId: input.thirdPlaceTeamId, ...d } : null)) : null;
  const now = FieldValue.serverTimestamp();
  const status = existing.exists ? prev!.status === 'disputed' ? 'pending_verification' : prev!.status : 'draft';
  await ref.set(
    {
      matchId,
      status: status === 'published' ? 'published' : status,
      winner,
      runnerUp,
      thirdPlace,
      notes: input.notes,
      media: input.media,
      disputeWindowHours: input.disputeWindowHours,
      disputeDeadline: null,
      updatedAt: now,
      ...(existing.exists ? {} : { createdAt: now, createdBy: actor.uid }),
    },
    { merge: true },
  );
  await writeMatchAudit(actor, existing.exists ? 'match.result.update' : 'match.result.create', {
    matchId,
    newState: { winnerTeamId: winner?.teamId ?? null, status },
  });
  return (await adminGetResult(matchId))!;
}

export async function adminSetResultStatus(
  actor: MatchActor,
  matchId: string,
  action: 'verify' | 'publish' | 'unpublish' | 'correct' | 'dispute',
  reason = '',
): Promise<MatchResultView> {
  const ref = db().collection(MATCH.results).doc(matchId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'result_not_found', 'No result exists for this match yet');
  const prev = mapResult(matchId, snap.data() ?? {});
  const now = FieldValue.serverTimestamp();
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  assertAdminOrOwner(actor, match as unknown as { ownerUid?: unknown; createdByUid?: unknown; classification?: unknown });

  if (action === 'verify') {
    if (!prev.winner) throw new ApiError(400, 'winner_required', 'Select a winning team first');
    await ref.update({ status: 'verified', verifiedBy: actor.uid, verifiedAt: now, updatedAt: now });
    await writeMatchAudit(actor, 'match.result.verify', { matchId, previousState: { status: prev.status }, newState: { status: 'verified' }, reason });
    return (await adminGetResult(matchId))!;
  }
  if (action === 'publish') {
    if (!prev.winner) throw new ApiError(400, 'winner_required', 'Select a winning team first');
    if (prev.status !== 'verified' && prev.status !== 'published') {
      throw new ApiError(409, 'not_verified', 'Verify the result before publishing it.');
    }
    const hours = prev.disputeWindowHours ?? 48;
    const deadLine = Timestamp.fromMillis(Date.now() + hours * 3_600_000);
    await ref.update({ status: 'published', publishedBy: actor.uid, publishedAt: now, disputeDeadline: deadLine, updatedAt: now });
    // Write the winner into the original match card (publishedWinner only on publish).
    await db().collection(MATCH.matches).doc(matchId).update({
      publishedWinner: {
        teamId: prev.winner.teamId,
        teamIdCode: prev.winner.teamIdCode,
        title: prev.winner.title,
        teamName: prev.winner.teamName,
        teamImage: prev.winner.teamImage,
        leaderName: prev.winner.leaderName,
        leaderImage: prev.winner.leaderImage,
        description: prev.winner.description,
        verified: true,
        publishedAt: new Date().toISOString(),
        hasResultMedia: prev.media.length > 0,
      },
      status: 'success',
      endedAt: match.endedAt ? match.endedAt : now,
      updatedAt: now,
    });
    await writeMatchAudit(actor, 'match.result.publish', { matchId, previousState: { status: prev.status }, newState: { status: 'published', winnerTeamId: prev.winner.teamId }, reason });
    const regs = await listMatchRegistrations(matchId);
    const resultUids = new Set<string>();
    for (const r of regs.confirmed) {
      if (r.leaderUid) resultUids.add(r.leaderUid);
      r.roster.forEach((p) => resultUids.add(p.uid));
    }
    const reg = await import('./match_registration_service.js');
    await reg.notifyMatchUsers(matchId, 'result_published', 'Result published', `The official result for “${match.title}” is now available.`, Array.from(resultUids));
    await reg.notifyMatchUsers(matchId, 'winner_announced', 'Winner announced', `${prev.winner.teamName} won “${match.title}”.`, Array.from(resultUids));
    return (await adminGetResult(matchId))!;
  }
  if (action === 'unpublish') {
    await ref.update({ status: 'unpublished', updatedAt: now });
    await db().collection(MATCH.matches).doc(matchId).update({ publishedWinner: FieldValue.delete(), updatedAt: now });
    await writeMatchAudit(actor, 'match.result.unpublish', { matchId, previousState: { status: prev.status }, newState: { status: 'unpublished' }, reason });
    return (await adminGetResult(matchId))!;
  }
  if (action === 'correct') {
    await ref.update({ status: 'draft', publishedAt: null, publishedBy: '', verifiedAt: null, verifiedBy: '', updatedAt: now });
    await db().collection(MATCH.matches).doc(matchId).update({ publishedWinner: FieldValue.delete(), updatedAt: now });
    await writeMatchAudit(actor, 'match.result.correct', { matchId, previousState: { status: prev.status }, newState: { status: 'draft' }, reason });
    return (await adminGetResult(matchId))!;
  }
  // dispute: mark open for review
  await ref.update({ status: 'disputed', updatedAt: now });
  await writeMatchAudit(actor, 'match.result.dispute', { matchId, previousState: { status: prev.status }, newState: { status: 'disputed' }, reason });
  return (await adminGetResult(matchId))!;
}

/* ------------------------------------------------------------------ */
/* Public result (only published is official)                          */
/* ------------------------------------------------------------------ */

export async function getPublicResult(matchId: string): Promise<{
  published: boolean;
  status: string;
  winner: WinnerDetailView | null;
  runnerUp: { teamId: string; teamName: string; teamIdCode: string } | null;
  thirdPlace: { teamId: string; teamName: string; teamIdCode: string } | null;
  notes: string;
  media: { url: string; kind: 'image' | 'video'; caption: string }[];
  publishedAt: string | null;
  disputeDeadline: string | null;
  disputesOpen: boolean;
}> {
  const doc = await getResultDoc(matchId);
  if (!doc.exists) {
    return { published: false, status: 'none', winner: null, runnerUp: null, thirdPlace: null, notes: '', media: [], publishedAt: null, disputeDeadline: null, disputesOpen: false };
  }
  const r = mapResult(matchId, doc.data() ?? {});
  if (r.status !== 'published') {
    // Never reveal unverified results as official.
    return { published: false, status: r.status, winner: null, runnerUp: null, thirdPlace: null, notes: '', media: [], publishedAt: null, disputeDeadline: null, disputesOpen: false };
  }
  const deadline = r.disputeDeadline;
  const disputesOpen = Boolean(deadline && Date.parse(deadline) > Date.now());
  return {
    published: true,
    status: r.status,
    winner: r.winner ? { ...r.winner, verified: true, publishedAt: r.publishedAt } : null,
    runnerUp: r.runnerUp,
    thirdPlace: r.thirdPlace,
    notes: r.notes,
    media: r.media,
    publishedAt: r.publishedAt,
    disputeDeadline: deadline,
    disputesOpen,
  };
}

/* ------------------------------------------------------------------ */
/* Disputes                                                            */
/* ------------------------------------------------------------------ */

export interface DisputeView {
  id: string;
  matchId: string;
  resultId: string;
  submittedByUid: string;
  submittedByName: string;
  teamId: string;
  teamName: string;
  title: string;
  description: string;
  evidence: { url: string; kind: 'image' | 'video' }[];
  status: 'open' | 'accepted' | 'rejected';
  decision: string;
  decidedBy: string;
  decidedAt: string | null;
  createdAt: string | null;
}

function mapDispute(id: string, data: FirebaseFirestore.DocumentData): DisputeView {
  const status = ['open', 'accepted', 'rejected'].includes(str(data.status)) ? (str(data.status) as DisputeView['status']) : 'open';
  return {
    id,
    matchId: str(data.matchId),
    resultId: str(data.resultId),
    submittedByUid: str(data.submittedByUid),
    submittedByName: str(data.submittedByName),
    teamId: str(data.teamId),
    teamName: str(data.teamName),
    title: str(data.title),
    description: str(data.description),
    evidence: Array.isArray(data.evidence) ? (data.evidence as DisputeView['evidence']) : [],
    status,
    decision: str(data.decision),
    decidedBy: str(data.decidedBy),
    decidedAt: toIso(data.decidedAt),
    createdAt: toIso(data.createdAt),
  };
}

/** Only registered teams' leaders can dispute a published result within the window. */
export async function submitDispute(uid: string, displayName: string, matchId: string, input: DisputeInput): Promise<DisputeView> {
  const result = await getPublicResult(matchId);
  if (!result.published) throw new ApiError(409, 'result_not_published', 'The result for this match has not been published yet.');
  if (!result.disputesOpen) throw new ApiError(409, 'dispute_closed', 'The dispute submission window is closed.');
  const team = await import('./match_registration_service.js').then((m) => m.loadCallerTeam(uid));
  if (!team) throw new ApiError(403, 'no_team', 'You need an active team to submit a dispute.');
  if (!team.leaderUidMatchesCaller) throw new ApiError(403, 'not_captain', 'Only the team leader can submit a dispute.');
  const regDoc = await db().collection(MATCH.registrations).doc(`${matchId}__${team.teamId}`).get();
  if (!regDoc.exists || regDoc.data()?.status !== 'confirmed') {
    throw new ApiError(403, 'not_participant', 'Only registered teams can submit a dispute.');
  }
  const existing = await db().collection(MATCH.disputes).where('matchId', '==', matchId).where('submittedByUid', '==', uid).where('status', '==', 'open').limit(1).get();
  if (!existing.empty) throw new ApiError(409, 'dispute_exists', 'You already have an open dispute for this match.');

  const ref = db().collection(MATCH.disputes).doc();
  await ref.set({
    matchId,
    resultId: matchId,
    submittedByUid: uid,
    submittedByName: displayName,
    teamId: team.teamId,
    teamName: team.teamName,
    title: input.title,
    description: input.description,
    evidence: input.evidence,
    status: 'open',
    decision: '',
    decidedBy: '',
    createdAt: FieldValue.serverTimestamp(),
  });
  return mapDispute(ref.id, (await ref.get()).data() ?? {});
}

export async function listDisputes(matchId?: string): Promise<DisputeView[]> {
  const col = db().collection(MATCH.disputes);
  const snap = matchId ? await col.where('matchId', '==', matchId).get() : await col.orderBy('createdAt', 'desc').limit(200).get().catch(() => col.get());
  return snap.docs.map((doc) => mapDispute(doc.id, doc.data())).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function adminDecideDispute(actor: MatchActor, disputeId: string, input: DisputeDecision): Promise<DisputeView> {
  const ref = db().collection(MATCH.disputes).doc(disputeId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'dispute_not_found', 'Dispute not found');
  if (snap.data()?.status !== 'open') throw new ApiError(409, 'dispute_resolved', 'This dispute has already been decided.');
  await ref.update({ status: input.decision, decision: input.reason, decidedBy: actor.uid, decidedAt: FieldValue.serverTimestamp() });
  await writeMatchAudit(actor, 'match.dispute.decide', { matchId: str(snap.data()?.matchId), targetId: disputeId, newState: { decision: input.decision }, reason: input.reason });
  const matchId = str(snap.data()?.matchId);
  if (input.decision === 'accepted') {
    const resultRef = db().collection(MATCH.results).doc(matchId);
    const rSnap = await resultRef.get();
    if (rSnap.exists && rSnap.data()?.status === 'published') {
      await resultRef.update({ status: 'disputed', updatedAt: FieldValue.serverTimestamp() });
      // Winner is kept in card until admin re-verifies; mark disputed flag in result.
    }
  }
  const uid = str(snap.data()?.submittedByUid);
  if (uid) {
    notify(uid, 'Dispute update', `Your dispute for this match was ${input.decision}.${input.reason ? ` ${input.reason}` : ''}`.trim(), matchId);
  }
  await db().collection(MATCH.disputes).doc(disputeId);
  return mapDispute(disputeId, (await ref.get()).data() ?? {});
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

export interface ReportView {
  id: string;
  type: 'player' | 'team' | 'match' | 'other';
  matchId: string;
  targetPlayerUid: string;
  targetTeamId: string;
  title: string;
  description: string;
  evidence: { url: string; kind: 'image' | 'video'; name: string }[];
  status: 'pending' | 'reviewing' | 'resolved' | 'rejected';
  adminNote: string;
  resolution: string;
  reportedByUid: string;
  reportedByName: string;
  createdAt: string | null;
  updatedAt: string | null;
  resolvedAt: string | null;
}

function mapReport(id: string, data: FirebaseFirestore.DocumentData): ReportView {
  const type = ['player', 'team', 'match', 'other'].includes(str(data.type)) ? (str(data.type) as ReportView['type']) : 'other';
  const status = ['pending', 'reviewing', 'resolved', 'rejected'].includes(str(data.status)) ? (str(data.status) as ReportView['status']) : 'pending';
  return {
    id,
    type,
    matchId: str(data.matchId),
    targetPlayerUid: str(data.targetPlayerUid),
    targetTeamId: str(data.targetTeamId),
    title: str(data.title),
    description: str(data.description),
    evidence: Array.isArray(data.evidence) ? (data.evidence as ReportView['evidence']) : [],
    status,
    adminNote: str(data.adminNote),
    resolution: str(data.resolution),
    reportedByUid: str(data.reportedByUid),
    reportedByName: str(data.reportedByName),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    resolvedAt: toIso(data.resolvedAt),
  };
}

/** Player submits a report. Linked to match when provided; validation of targets. */
export async function createReport(uid: string, displayName: string, input: CreateReportInput): Promise<ReportView> {
  const d = db();
  if (input.type === 'match' && !input.matchId) throw new ApiError(400, 'match_required', 'Select the match you are reporting');
  if (input.type === 'team' && !input.targetTeamId) throw new ApiError(400, 'team_required', 'Select the team you are reporting');
  if (input.type === 'player' && !input.targetPlayerUid) throw new ApiError(400, 'player_required', 'Select the player you are reporting');
  if (input.matchId) {
    const m = await getMatchView(input.matchId);
    if (!m) throw new ApiError(404, 'match_not_found', 'The match you are reporting was not found');
  }
  if (input.targetTeamId) {
    const t = await d.collection('esportsTeams').doc(input.targetTeamId).get();
    if (!t.exists) throw new ApiError(404, 'team_not_found', 'The reported team was not found');
  }
  // Simple abuse protection: max 5 reports per user per hour.
  const recent = await d
    .collection(MATCH.reports)
    .where('reportedByUid', '==', uid)
    .where('createdAt', '>=', Timestamp.fromMillis(Date.now() - 3_600_000))
    .limit(6)
    .get()
    .catch(() => null);
  if (recent && recent.size >= 5) throw new ApiError(429, 'report_rate_limited', 'Too many reports submitted recently. Try again later.');

  const ref = d.collection(MATCH.reports).doc();
  await ref.set({
    ...input,
    status: 'pending',
    adminNote: '',
    resolution: '',
    reportedByUid: uid,
    reportedByName: displayName,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return mapReport(ref.id, (await ref.get()).data() ?? {});
}

export async function listMyReports(uid: string): Promise<ReportView[]> {
  const snap = await db().collection(MATCH.reports).where('reportedByUid', '==', uid).get().catch(() => null);
  if (!snap) return [];
  return snap.docs.map((doc) => mapReport(doc.id, doc.data())).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function adminListReports(filter: {
  status?: ReportView['status'];
  type?: ReportView['type'];
  matchId?: string;
  targetTeamId?: string;
  targetPlayerUid?: string;
  q?: string;
  cursor?: string;
  limit?: number;
}): Promise<{ reports: ReportView[]; nextCursor: string | null; total: number }> {
  const snap = await db().collection(MATCH.reports).get();
  const pageSize = Math.min(Math.max(filter.limit ?? 25, 1), 100);
  let all = snap.docs
    .map((doc) => mapReport(doc.id, doc.data()))
    .filter((r) => !filter.status || r.status === filter.status)
    .filter((r) => !filter.type || r.type === filter.type)
    .filter((r) => !filter.matchId || r.matchId === filter.matchId)
    .filter((r) => !filter.targetTeamId || r.targetTeamId === filter.targetTeamId)
    .filter((r) => !filter.targetPlayerUid || r.targetPlayerUid === filter.targetPlayerUid)
    .filter((r) => {
      if (!filter.q) return true;
      const n = filter.q.toLowerCase();
      return r.title.toLowerCase().includes(n) || r.description.toLowerCase().includes(n) || r.reportedByName.toLowerCase().includes(n) || r.matchId.toLowerCase().includes(n);
    });
  all = all.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const decoded = decodeCursor(filter.cursor, (x): x is { v: 1; after: string } => typeof x === 'object' && x !== null && (x as { v?: number }).v === 1 && typeof (x as { after?: string }).after === 'string');
  let start = 0;
  if (decoded) {
    const idx = all.findIndex((r) => r.id === decoded.after);
    start = idx >= 0 ? idx + 1 : 0;
  }
  const page = all.slice(start, start + pageSize);
  const last = page[page.length - 1];
  return {
    reports: page,
    total: all.length,
    nextCursor: start + pageSize < all.length && last ? encodeCursor({ v: 1, after: last.id }) : null,
  };
}

export async function adminUpdateReport(actor: MatchActor, reportId: string, patch: ReportAdminPatch): Promise<ReportView> {
  const ref = db().collection(MATCH.reports).doc(reportId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'report_not_found', 'Report not found');
  const prev = mapReport(reportId, snap.data() ?? {});
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.status) update.status = patch.status;
  if (patch.adminNote !== undefined) update.adminNote = patch.adminNote;
  if (patch.resolution !== undefined) update.resolution = patch.resolution;
  if (patch.status === 'resolved' || patch.status === 'rejected') {
    update.resolvedAt = FieldValue.serverTimestamp();
    update.resolvedBy = actor.uid;
  }

  // Apply permitted moderation action on the reported team.
  if (patch.action === 'suspend_team' || patch.action === 'ban_team') {
    if (!prev.targetTeamId) throw new ApiError(400, 'team_required', 'This report has no target team to moderate');
    await db().collection('esportsTeams').doc(prev.targetTeamId).update({
      status: patch.action === 'suspend_team' ? 'suspended' : 'banned',
      updatedAt: FieldValue.serverTimestamp(),
      moderationReason: patch.reason,
    });
    update.status = 'resolved';
    update.resolvedAt = FieldValue.serverTimestamp();
    update.resolution = `${patch.action === 'suspend_team' ? 'Team suspended' : 'Team banned'}${patch.reason ? `: ${patch.reason}` : ''}`;
  }
  await ref.update(update);
  await writeMatchAudit(actor, patch.status === 'rejected' ? 'match.report.reject' : patch.status === 'resolved' ? 'match.report.resolve' : 'match.report.update', {
    matchId: prev.matchId || null,
    targetId: reportId,
    previousState: { status: prev.status },
    newState: { ...patch },
  });
  if (prev.reportedByUid && patch.status && patch.status !== prev.status) {
    notify(prev.reportedByUid, 'Report status updated', `Your report “${prev.title}” is now ${patch.status}.${patch.resolution ? ` ${patch.resolution}` : ''}`.trim(), prev.matchId);
  }
  return mapReport(reportId, (await ref.get()).data() ?? {});
}

/** Public match page: number of reports isn't shown; only a safe flag if the user reported this match. */
export async function hasReportedMatch(uid: string, matchId: string): Promise<boolean> {
  const snap = await db()
    .collection(MATCH.reports)
    .where('reportedByUid', '==', uid)
    .where('matchId', '==', matchId)
    .limit(1)
    .get()
    .catch(() => null);
  return Boolean(snap && !snap.empty);
}

/** Returns matches a player is registered in (for the "My Matches" view). */
export async function listMyRegisteredMatches(uid: string): Promise<{ matchId: string; teamId: string; status: string }[]> {
  const d = db();
  const regs = await d.collection(MATCH.registrations).where('leaderUid', '==', uid).get().catch(() => null);
  const result: { matchId: string; teamId: string; status: string }[] = [];
  const add = (doc: FirebaseFirestore.QueryDocumentSnapshot) => {
    const data = doc.data();
    if (data.status === 'cancelled') return;
    result.push({ matchId: str(data.matchId), teamId: str(data.teamId), status: str(data.status) });
  };
  if (regs) regs.docs.forEach(add);
  return result;
}

export type { RegistrationView };
export type { MatchView };