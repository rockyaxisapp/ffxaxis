'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  addAnnouncement,
  bulkNotifyMatch,
  createMatchInvite,
  decideDispute,
  decideRegistration,
  deleteMatch,
  duplicateMatch,
  featureMatch,
  fetchAdminCredentials,
  fetchAdminMatch,
  fetchMatchAudit,
  fetchMatchInvites,
  registrationExportUrl,
  releaseCredentials,
  revokeCredentials,
  revokeMatchInvite,
  saveCredentials,
  saveMatchResult,
  setMatchStatus,
  setResultStatus,
  updateMatch,
  uploadMatchAdminMedia,
} from '@/lib/match-api';
import type { AdminMatch, MatchCredentialsStatus, MatchDispute, MatchRegistration, MatchResultData } from '@/lib/match-api';
import { Notice } from '@/lib/components';
import { MatchForm, Section } from './MatchForm';
import { MatchAdminTools } from './MatchAdminTools';
import { buildPayload, formFromMatch, type MatchDefinitions, type MatchFormState, type MatchOptionCatalog } from './match-form';
import type { MatchCategory } from '@/lib/match-api';

interface DetailBundle {
  match: AdminMatch;
  registrations: {
    confirmed: MatchRegistration[];
    waitlisted: MatchRegistration[];
    cancelled: MatchRegistration[];
    pending?: MatchRegistration[];
    disqualified?: MatchRegistration[];
    rejected?: MatchRegistration[];
  };
  credentials: MatchCredentialsStatus;
  result: MatchResultData | null;
  disputes: MatchDispute[];
  audit: { id: string; action: string; reason: string; createdAt: string | null; adminEmail: string }[];
}

function fmt(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === 'active' || status === 'confirmed' || status === 'published' || status === 'verified' || status === 'resolved'
      ? 'bg-success/10 text-success'
      : status === 'playing' || status === 'open' || status === 'pending' || status === 'draft'
        ? 'bg-primary/10 text-primaryBright'
        : status === 'expired' || status === 'waitlisted' || status === 'reviewing' || status === 'unpublished' || status === 'disputed'
          ? 'bg-warning/10 text-warning'
          : 'bg-danger/10 text-danger';
  return <span className={`badge ${cls}`}>{status.toUpperCase()}</span>;
}

export function MatchAdminDetail({
  matchId,
  catalogs,
  definitions,
  categories,
  onNotice,
  onError,
  onChanged,
  onBack,
}: {
  matchId: string;
  catalogs: MatchOptionCatalog[];
  definitions: MatchDefinitions | null;
  categories: MatchCategory[];
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onChanged: () => void;
  onBack: () => void;
}) {
  const [bundle, setBundle] = useState<DetailBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState<MatchFormState | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminMatch(matchId);
      setBundle(data as DetailBundle);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load match');
    } finally {
      setLoading(false);
    }
  }, [matchId, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading || !bundle) return <div className="mt-4 text-slate-400">Loading match…</div>;
  const { match } = bundle;

  const refresh = async (msg?: string) => {
    if (msg) onNotice(msg);
    await load();
    onChanged();
  };

  const changeStatus = async (status: string) => {
    try {
      await setMatchStatus(match.id, status, 'admin status change');
      await refresh(`Match status set to ${status}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Status change failed');
    }
  };

  const saveEdit = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const payload = buildPayload(form);
      delete payload.status;
      if (match.classification === 'creator') delete payload.classification;
      await updateMatch(match.id, payload);
      setEditOpen(false);
      await refresh('Match updated');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const removeMatch = async () => {
    if (typeof window !== 'undefined' && window.confirm('Archive/delete this match? Registered teams are kept in history.')) {
      try {
        await deleteMatch(match.id, 'deleted from admin');
        onNotice('Match archived');
        onBack();
        onChanged();
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Delete failed');
      }
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <button className="btn-secondary btn-sm mb-2" onClick={onBack}>
            ← All matches
          </button>
          <h2 className="text-xl font-extrabold">{match.title}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <StatusBadge status={match.status} />
            <span className="badge bg-primary/10 text-primaryBright">
              {match.classification === 'creator' ? 'Creator-hosted' : match.classification === 'competitive' ? 'Competitive' : 'eSports'}
            </span>
            <span className="badge bg-primary/10 text-primaryBright">{match.categoryName}</span>
            {match.classification === 'creator' ? <span>by {match.creatorName || match.ownerUid || 'Creator'}</span> : null}
            <span>
              {match.registeredTeams} teams · {match.registeredPlayers} players
            </span>
            <span className="font-mono">{match.id}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {match.status !== 'active' ? (
            <button className="btn-primary btn-sm" onClick={() => void changeStatus('active')}>
              Publish (Active)
            </button>
          ) : null}
          {match.status !== 'playing' ? (
            <button className="btn-secondary btn-sm" onClick={() => void changeStatus('playing')}>
              Set Playing
            </button>
          ) : null}
          {match.status !== 'expired' ? (
            <button className="btn-secondary btn-sm" onClick={() => void changeStatus('expired')}>
              Mark Expired
            </button>
          ) : null}
          {match.status !== 'success' ? (
            <button className="btn-secondary btn-sm" onClick={() => void changeStatus('success')}>
              Mark Success
            </button>
          ) : null}
          {match.status !== 'cancelled' ? (
            <button className="btn-danger btn-sm" onClick={() => void changeStatus('cancelled')}>
              Cancel
            </button>
          ) : null}
          <button
            className="btn-secondary btn-sm"
            onClick={() => {
              if (!editOpen && !form) setForm(formFromMatch(match));
              setEditOpen((v) => !v);
            }}
          >
            {editOpen ? 'Close editor' : 'Edit match'}
          </button>
          <button className="btn-danger btn-sm" onClick={() => void removeMatch()}>
            Delete
          </button>
        </div>
      </div>

      {editOpen && form ? (
        <div className="card space-y-3">
          <MatchForm form={form} setForm={(updater) => setForm(updater(form))} catalogs={catalogs} definitions={definitions} categories={categories} match={match} />
          <div className="flex gap-2">
            <button className="btn-primary" disabled={saving} onClick={() => void saveEdit()}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            <button className="btn-secondary" onClick={() => setEditOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {/* REGISTRATIONS */}
      <div className="card">
        <h3 className="mb-2 text-lg font-bold">Team Registrations</h3>
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            ['Confirmed teams', bundle.registrations.confirmed.length],
            ['Confirmed players', bundle.registrations.confirmed.reduce((sum, r) => sum + (r.playerCount || 0), 0)],
            ['Pending approval', bundle.registrations.pending?.length ?? 0],
            ['Waitlisted', bundle.registrations.waitlisted.length],
            ['Cancelled', bundle.registrations.cancelled.length],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-border bg-raised p-3">
              <div className="text-xs text-slate-400">{label}</div>
              <div className="text-2xl font-extrabold text-primaryBright">{value}</div>
            </div>
          ))}
        </div>
        <RegistrationList title="Pending approval" rows={bundle.registrations.pending ?? []} matchId={match.id} onRefresh={refresh} onError={onError} onNotice={onNotice} allowDecision />
        <RegistrationList title="Confirmed" rows={bundle.registrations.confirmed} matchId={match.id} onRefresh={refresh} onError={onError} onNotice={onNotice} />
        <RegistrationList title="Waitlisted" rows={bundle.registrations.waitlisted} matchId={match.id} onRefresh={refresh} onError={onError} onNotice={onNotice} />
        <RegistrationList title="Disqualified" rows={bundle.registrations.disqualified ?? []} matchId={match.id} onRefresh={refresh} onError={onError} onNotice={onNotice} />
        <RegistrationList title="Cancelled" rows={bundle.registrations.cancelled} matchId={match.id} onRefresh={refresh} onError={onError} onNotice={onNotice} />
      </div>

      {/* ADMIN TOOLS: duplicate, feature, export, announcements, invites, bulk notify */}
      <MatchAdminTools key={match.updatedAt ?? ''} match={match} onRefresh={refresh} onNotice={onNotice} onError={onError} onDuplicated={(id) => { onChanged(); onBack(); void id; }} />

      {/* CREDENTIALS */}
      <CredentialsPanel matchId={match.id} onRefresh={refresh} onError={onError} onNotice={onNotice} />

      {/* RESULT */}
      <ResultPanel matchId={match.id} result={bundle.result} registrations={bundle.registrations.confirmed} onRefresh={refresh} onError={onError} onNotice={onNotice} />

      {/* DISPUTES */}
      {bundle.disputes.length > 0 ? (
        <div className="card">
          <h3 className="mb-2 text-lg font-bold">Disputes</h3>
          <div className="space-y-2">
            {bundle.disputes.map((d) => (
              <div key={d.id} className="rounded-lg border border-border bg-raised p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={d.status} />
                  <span className="font-semibold">{d.title}</span>
                  <span className="text-xs text-slate-400">by {d.teamName || d.submittedByName}</span>
                </div>
                <p className="mt-1 text-sm text-slate-300">{d.description}</p>
                {d.status === 'open' ? (
                  <div className="mt-2 flex gap-2">
                    <button
                      className="btn-danger btn-sm"
                      onClick={async () => {
                        try {
                          await decideDispute(d.id, 'rejected', 'Rejected by admin');
                          await refresh('Dispute rejected');
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Failed');
                        }
                      }}
                    >
                      Reject
                    </button>
                    <button
                      className="btn-primary btn-sm"
                      onClick={async () => {
                        if (typeof window !== 'undefined' && window.confirm('Accept this dispute? The published result will be marked disputed for correction.')) {
                          try {
                            await decideDispute(d.id, 'accepted', 'Accepted by admin');
                            await refresh('Dispute accepted');
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Failed');
                          }
                        }
                      }}
                    >
                      Accept
                    </button>
                  </div>
                ) : (
                  <div className="mt-1 text-xs text-slate-400">Decision: {d.decision || d.status}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* AUDIT */}
      <div className="card overflow-x-auto">
        <h3 className="mb-2 text-lg font-bold">Audit Log</h3>
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-400">
            <tr>
              <th className="pb-2">When</th>
              <th className="pb-2">Action</th>
              <th className="pb-2">Admin</th>
              <th className="pb-2">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {bundle.audit.map((a) => (
              <tr key={a.id}>
                <td className="py-1.5 text-xs text-slate-400">{fmt(a.createdAt)}</td>
                <td className="py-1.5 font-semibold">{a.action}</td>
                <td className="py-1.5 text-xs text-slate-300">{a.adminEmail || '—'}</td>
                <td className="py-1.5 text-xs text-slate-400">{a.reason || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RegistrationList({
  title,
  rows,
  matchId,
  onRefresh,
  onError,
  onNotice,
  allowDecision = false,
}: {
  title: string;
  rows: MatchRegistration[];
  matchId: string;
  onRefresh: (msg?: string) => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  allowDecision?: boolean;
}) {
  if (rows.length === 0) return null;
  const decide = async (regId: string, action: 'approve' | 'reject' | 'remove' | 'disqualify' | 'reinstate' | 'move_to_waitlist' | 'promote', msg: string) => {
    try {
      await decideRegistration(matchId, regId, action, 'admin decision');
      onNotice(msg);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed');
    }
  };
  return (
    <div className="mt-4">
      <div className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-400">
        {title} ({rows.length})
      </div>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-raised p-3">
            <div>
              <div className="font-semibold">
                {r.teamName} <span className="ml-1 font-mono text-xs text-primaryBright">{r.teamIdCode}</span>
              </div>
              <div className="text-xs text-slate-400">
                Leader @{r.leaderName || '—'} · {r.playerCount} players · {r.roster.map((p) => `@${p.username || p.ign || 'player'}`).join(', ')}
              </div>
            </div>
            <div className="flex gap-2">
              {r.status === 'waitlisted' ? (
                <button
                  className="btn-primary btn-sm"
                  onClick={() => void decide(r.id, 'promote', 'Team promoted from waitlist')}
                >
                  Promote
                </button>
              ) : null}
              {allowDecision && r.status === 'pending' ? (
                <>
                  <button className="btn-primary btn-sm" onClick={() => void decide(r.id, 'approve', 'Registration approved')}>
                    Approve
                  </button>
                  <button className="btn-danger btn-sm" onClick={() => void decide(r.id, 'reject', 'Registration rejected')}>
                    Reject
                  </button>
                </>
              ) : null}
              {r.status === 'disqualified' ? (
                <button className="btn-secondary btn-sm" onClick={() => void decide(r.id, 'reinstate', 'Registration reinstated')}>
                  Reinstate
                </button>
              ) : null}
              {r.status !== 'cancelled' && r.status !== 'rejected' ? (
                <button
                  className="btn-danger btn-sm"
                  onClick={() => {
                    if (typeof window !== 'undefined' && window.confirm(`Remove ${r.teamName || r.leaderName || 'this registration'} from this match?`)) {
                      void decide(r.id, 'remove', 'Registration removed');
                    }
                  }}
                >
                  Remove
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CredentialsPanel({
  matchId,
  onRefresh,
  onError,
  onNotice,
}: {
  matchId: string;
  onRefresh: (msg?: string) => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [status, setStatus] = useState<MatchCredentialsStatus | null>(null);
  const [roomId, setRoomId] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [releaseMode, setReleaseMode] = useState<'manual' | 'immediate' | 'scheduled'>('manual');
  const [releaseAt, setReleaseAt] = useState('');
  const [visible, setVisible] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchAdminCredentials(matchId);
      setStatus(data.status);
      setRoomId(data.credentials.roomId);
      setRoomPassword(data.credentials.roomPassword);
      setReleaseMode(data.status.releaseMode);
      setReleaseAt(data.status.releaseAt ? data.status.releaseAt.slice(0, 16) : '');
      setVisible(data.status.visible);
      setNote(data.status.note);
    } catch {
      // ignore
    }
  }, [matchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      await saveCredentials(matchId, {
        roomId: roomId.trim(),
        roomPassword: roomPassword.trim(),
        releaseMode,
        releaseAt: releaseMode === 'scheduled' && releaseAt ? new Date(releaseAt).toISOString() : null,
        visible,
        note: note.trim(),
      });
      onNotice('Credentials saved');
      await load();
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save credentials');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card">
      <h3 className="mb-2 text-lg font-bold">Room Credentials</h3>
      <p className="mb-3 text-xs text-slate-400">
        Credentials are encrypted at rest. They are never returned in public APIs; only released credentials are revealed to
        confirmed registered team members. Status:{' '}
        {status?.hasCredentials ? <StatusBadge status={status.released ? 'released' : 'hidden'} /> : <StatusBadge status="not set" />}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Room ID</label>
          <input className="input font-mono" value={roomId} onChange={(e) => setRoomId(e.target.value)} />
        </div>
        <div>
          <label className="label">Room Password</label>
          <input className="input font-mono" value={roomPassword} onChange={(e) => setRoomPassword(e.target.value)} />
        </div>
        <div>
          <label className="label">Release mode</label>
          <select className="input" value={releaseMode} onChange={(e) => setReleaseMode(e.target.value as 'manual' | 'immediate' | 'scheduled')}>
            <option value="manual">Manual (hidden until released)</option>
            <option value="immediate">Immediate release</option>
            <option value="scheduled">Scheduled release</option>
          </select>
        </div>
        {releaseMode === 'scheduled' ? (
          <div>
            <label className="label">Release at</label>
            <input type="datetime-local" className="input" value={releaseAt} onChange={(e) => setReleaseAt(e.target.value)} />
          </div>
        ) : null}
        {releaseMode === 'manual' ? (
          <label className="flex items-center gap-2 text-sm text-slate-300 sm:pt-6">
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
            Visible to eligible registered teams now
          </label>
        ) : null}
        <div className="sm:col-span-2">
          <label className="label">Note (shown with credentials)</label>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-primary btn-sm" disabled={saving} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save credentials'}
        </button>
        <button
          className="btn-secondary btn-sm"
          onClick={async () => {
            try {
              const { status: next } = await releaseCredentials(matchId, 'released by admin');
              setStatus(next);
              onNotice('Credentials released and teams notified');
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Release failed');
            }
          }}
        >
          Release now
        </button>
        <button
          className="btn-danger btn-sm"
          onClick={async () => {
            try {
              await revokeCredentials(matchId, 'revoked by admin');
              setVisible(false);
              setReleaseMode('manual');
              onNotice('Credentials revoked/hidden');
              await load();
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Revoke failed');
            }
          }}
        >
          Revoke / hide
        </button>
      </div>
    </div>
  );
}

function ResultPanel({
  matchId,
  result,
  registrations,
  onRefresh,
  onError,
  onNotice,
}: {
  matchId: string;
  result: MatchResultData | null;
  registrations: MatchRegistration[];
  onRefresh: (msg?: string) => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [teamId, setTeamId] = useState(result?.winner?.teamId ?? '');
  const [title, setTitle] = useState(result?.winner?.title ?? 'Champion');
  const [customTeamName, setCustomTeamName] = useState('');
  const [customLeaderName, setCustomLeaderName] = useState('');
  const [description, setDescription] = useState(result?.winner?.description ?? '');
  const [notes, setNotes] = useState(result?.notes ?? '');
  const [media, setMedia] = useState(result?.media ?? []);
  const [disputeHours, setDisputeHours] = useState(result?.disputeWindowHours ?? 48);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const saveDraft = async () => {
    if (!teamId) {
      onError('Select a winning team first');
      return;
    }
    setSaving(true);
    try {
      await saveMatchResult(matchId, {
        winner: { teamId, title, customTeamName, customLeaderName, customTeamImage: '', description },
        runnerUpTeamId: '',
        thirdPlaceTeamId: '',
        notes,
        media,
        disputeWindowHours: disputeHours,
      });
      onNotice('Result saved (draft)');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const act = async (action: 'verify' | 'publish' | 'unpublish' | 'correct', message: string) => {
    try {
      await setResultStatus(matchId, action, `${action} by admin`);
      onNotice(message);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const addMedia = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadMatchAdminMedia(file);
      setMedia([...media, { url: uploaded.url, kind: uploaded.kind, caption: '' }]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const winner = result?.winner;

  return (
    <div className="card">
      <h3 className="mb-2 text-lg font-bold">Result & Winner</h3>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-400">
        {result ? <StatusBadge status={result.status} /> : <span>No result yet</span>}
        {result?.publishedAt ? <span>Published {fmt(result.publishedAt)}</span> : null}
        {result?.disputeDeadline ? <span>Dispute deadline {fmt(result.disputeDeadline)}</span> : null}
      </div>

      {winner ? (
        <div className="mb-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          <div className="font-bold text-warning">Current winner: {winner.title} — {winner.teamName}</div>
          <div className="text-xs text-slate-300">
            Team ID {winner.teamIdCode} · Leader @{winner.leaderName || '—'}
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Winning team (from registrations)</label>
          <select className="input" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">— Select team —</option>
            {registrations.map((r) => (
              <option key={r.teamId} value={r.teamId}>
                {r.teamName} ({r.teamIdCode})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Winner title</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Champion" />
        </div>
        <div>
          <label className="label">Override team name (optional)</label>
          <input className="input" value={customTeamName} onChange={(e) => setCustomTeamName(e.target.value)} placeholder="Leave empty to use team name" />
        </div>
        <div>
          <label className="label">Override leader name (optional)</label>
          <input className="input" value={customLeaderName} onChange={(e) => setCustomLeaderName(e.target.value)} placeholder="Leave empty to use leader" />
        </div>
      </div>
      <div className="mt-3">
        <label className="label">Winner description</label>
        <textarea className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="mt-3">
        <label className="label">Result notes</label>
        <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label">Dispute window (hours)</label>
          <input type="number" className="input" min={0} value={disputeHours} onChange={(e) => setDisputeHours(Number(e.target.value) || 0)} />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Result media</label>
          <div className="flex flex-wrap items-center gap-2">
            {media.map((m, i) => (
              <span key={i} className="flex items-center gap-1 rounded border border-border bg-raised px-2 py-1 text-xs">
                {m.kind} · {m.url.slice(-24)}
                <button type="button" className="text-danger" onClick={() => setMedia(media.filter((_, idx) => idx !== i))}>
                  ✕
                </button>
              </span>
            ))}
            <label className="btn-secondary btn-sm cursor-pointer">
              {uploading ? 'Uploading…' : '+ Upload screenshot/video'}
              <input type="file" accept="image/*,video/*" className="hidden" onChange={(e) => void addMedia(e.target.files?.[0] ?? null)} />
            </label>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-primary btn-sm" disabled={saving} onClick={() => void saveDraft()}>
          {saving ? 'Saving…' : 'Save draft result'}
        </button>
        {result && (result.status === 'draft' || result.status === 'pending_verification') ? (
          <button className="btn-secondary btn-sm" onClick={() => void act('verify', 'Result verified')}>
            Verify
          </button>
        ) : null}
        {result && (result.status === 'verified' || result.status === 'published') ? (
          <button className="btn-primary btn-sm" onClick={() => void act('publish', 'Result published — winner shown in match card')}>
            {result.status === 'published' ? 'Re-publish' : 'Publish result'}
          </button>
        ) : null}
        {result?.status === 'published' ? (
          <button className="btn-danger btn-sm" onClick={() => void act('unpublish', 'Result unpublished')}>
            Unpublish
          </button>
        ) : null}
        {result ? (
          <button className="btn-secondary btn-sm" onClick={() => void act('correct', 'Result reset to draft')}>
            Correct / reset
          </button>
        ) : null}
      </div>
      <p className="mt-2 text-xs text-slate-500">Winner data is fetched automatically from the Team System at save time; overrides are display-only. Publishing sets match status to success and shows the winner in the original match card.</p>
    </div>
  );
}

export { Notice };