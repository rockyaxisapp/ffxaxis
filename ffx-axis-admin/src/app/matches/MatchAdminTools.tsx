'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  addAnnouncement,
  bulkNotifyMatch,
  createMatchInvite,
  duplicateMatch,
  featureMatch,
  fetchMatchInvites,
  registrationExportUrl,
  removeAnnouncement,
  revokeMatchInvite,
} from '@/lib/match-api';
import type { AdminMatch, MatchInviteRecord } from '@/lib/match-api';

export function MatchAdminTools({
  match,
  onRefresh,
  onNotice,
  onError,
  onDuplicated,
}: {
  match: AdminMatch;
  onRefresh: (msg?: string) => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onDuplicated: (id: string) => void;
}) {
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const [inviteUid, setInviteUid] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invites, setInvites] = useState<MatchInviteRecord[]>([]);
  const [bulkTitle, setBulkTitle] = useState('');
  const [bulkBody, setBulkBody] = useState('');
  const [bulkTarget, setBulkTarget] = useState<'all_registered' | 'confirmed' | 'waitlisted' | 'teams'>('all_registered');
  const [busy, setBusy] = useState(false);

  const loadInvites = useCallback(async () => {
    try {
      setInvites(await fetchMatchInvites(match.id));
    } catch {
      setInvites([]);
    }
  }, [match.id]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try {
      await fn();
      onNotice(msg);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card space-y-4">
      <h3 className="text-lg font-bold">Admin tools</h3>

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2">
        <button
          className="btn-secondary btn-sm"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const copy = await duplicateMatch(match.id);
              onDuplicated(copy.id);
            }, 'Match duplicated as a new draft')
          }
        >
          Duplicate match
        </button>
        <button
          className={match.featured ? 'btn-danger btn-sm' : 'btn-secondary btn-sm'}
          disabled={busy}
          onClick={() => void run(() => featureMatch(match.id, !match.featured, 0), match.featured ? 'Unpinned' : 'Pinned to top of Competitive Matches')}
        >
          {match.featured ? 'Unfeature' : 'Feature (pin top)'}
        </button>
        <a className="btn-secondary btn-sm" href={registrationExportUrl(match.id)} target="_blank" rel="noreferrer">
          Export registrations CSV
        </a>
      </div>

      <div className="grid gap-3 text-xs text-slate-400 sm:grid-cols-4">
        <div className="rounded-lg border border-border bg-raised p-2">
          <div className="text-slate-500">Classification</div>
          <div className="font-semibold text-slate-200">{match.classification ?? (match.competitionType === 'esports' ? 'esports' : 'competitive')}</div>
        </div>
        <div className="rounded-lg border border-border bg-raised p-2">
          <div className="text-slate-500">Competition type</div>
          <div className="font-semibold text-slate-200">{match.competitionType}</div>
        </div>
        <div className="rounded-lg border border-border bg-raised p-2">
          <div className="text-slate-500">Registration</div>
          <div className="font-semibold text-slate-200">
            {match.registrationType === 'individual' ? 'Individual' : 'Team'} · {match.approvalMode === 'manual' ? 'manual approval' : 'auto'}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-raised p-2">
          <div className="text-slate-500">Visibility</div>
          <div className="font-semibold text-slate-200">{match.visibility ?? 'public'}</div>
        </div>
      </div>

      {/* Announcements */}
      <div>
        <h4 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">Announcements (shown on match page)</h4>
        <div className="space-y-2">
          {(match.announcements ?? []).map((a) => (
            <div key={a.id} className="flex items-start justify-between gap-2 rounded-lg border border-border bg-raised p-2 text-sm">
              <div>
                <div className="font-semibold">
                  {a.pinned ? '📌 ' : ''}
                  {a.title}
                </div>
                <div className="text-xs text-slate-400">{a.body}</div>
              </div>
              <button
                className="btn-danger btn-sm"
                onClick={() => void run(() => removeAnnouncement(match.id, a.id), 'Announcement removed')}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input className="input" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} placeholder="Announcement title" />
          <input className="input sm:col-span-2" value={annBody} onChange={(e) => setAnnBody(e.target.value)} placeholder="Message for participants" />
        </div>
        <div className="mt-2 flex items-center gap-3">
          <label className="flex items-center gap-1 text-xs text-slate-300">
            <input type="checkbox" checked={annPinned} onChange={(e) => setAnnPinned(e.target.checked)} />
            Pin
          </label>
          <button
            className="btn-primary btn-sm"
            disabled={busy || annTitle.trim().length < 2 || annBody.trim().length < 2}
            onClick={() =>
              void run(async () => {
                await addAnnouncement(match.id, { title: annTitle.trim(), body: annBody.trim(), pinned: annPinned });
                setAnnTitle('');
                setAnnBody('');
                setAnnPinned(false);
              }, 'Announcement published — participants notified')
            }
          >
            Publish announcement
          </button>
        </div>
      </div>

      {/* Invitations */}
      <div>
        <h4 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">Private invitations</h4>
        <div className="space-y-1">
          {invites.map((inv) => (
            <div key={inv.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-raised p-2 text-xs">
              <div>
                <span className="badge bg-primary/10 text-primaryBright">{inv.status.toUpperCase()}</span>{' '}
                {inv.uid ? `user ${inv.uid.slice(0, 8)}` : inv.email || 'invite'} · token <span className="font-mono">{inv.token.slice(0, 10)}…</span>
              </div>
              {inv.status === 'pending' ? (
                <button className="btn-danger btn-sm" onClick={() => void run(async () => { await revokeMatchInvite(inv.id); await loadInvites(); }, 'Invitation revoked')}>
                  Revoke
                </button>
              ) : null}
            </div>
          ))}
          {invites.length === 0 ? <div className="text-xs text-slate-500">No invitations yet.</div> : null}
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input className="input" value={inviteUid} onChange={(e) => setInviteUid(e.target.value)} placeholder="Invite user id (uid)" />
          <input className="input" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="or email" />
          <button
            className="btn-secondary btn-sm"
            disabled={busy || (!inviteUid.trim() && !inviteEmail.trim())}
            onClick={() =>
              void run(async () => {
                await createMatchInvite(match.id, { ...(inviteUid.trim() ? { uid: inviteUid.trim() } : {}), ...(inviteEmail.trim() ? { email: inviteEmail.trim() } : {}) });
                setInviteUid('');
                setInviteEmail('');
                await loadInvites();
              }, 'Invitation sent')
            }
          >
            Send invitation
          </button>
        </div>
      </div>

      {/* Bulk notify */}
      <div>
        <h4 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">Bulk notification to participants</h4>
        <div className="grid gap-2 sm:grid-cols-4">
          <input className="input" value={bulkTitle} onChange={(e) => setBulkTitle(e.target.value)} placeholder="Title" />
          <input className="input sm:col-span-2" value={bulkBody} onChange={(e) => setBulkBody(e.target.value)} placeholder="Message" />
          <select className="input" value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value as typeof bulkTarget)}>
            <option value="all_registered">All registered</option>
            <option value="confirmed">Confirmed only</option>
            <option value="waitlisted">Waitlisted only</option>
            <option value="teams">Team leaders only</option>
          </select>
        </div>
        <button
          className="btn-secondary btn-sm mt-2"
          disabled={busy || bulkTitle.trim().length < 2 || bulkBody.trim().length < 2}
          onClick={() =>
            void run(async () => {
              const res = await bulkNotifyMatch(match.id, { title: bulkTitle.trim(), body: bulkBody.trim(), target: bulkTarget });
              setBulkTitle('');
              setBulkBody('');
              onNotice(`Notification sent to ${res.notified} participant(s)`);
            }, 'Bulk notification sent')
          }
        >
          Send notification
        </button>
      </div>
    </div>
  );
}