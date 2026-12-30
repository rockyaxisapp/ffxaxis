'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  fetchAdminCredentials,
  fetchCredentialsOverview,
  releaseCredentials,
  revokeCredentials,
  saveCredentials,
} from '@/lib/match-api';
import type { CredentialsOverviewItem } from '@/lib/match-api';

function fmt(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function StatusPill({ item }: { item: CredentialsOverviewItem }) {
  const c = item.credentials;
  const label = !c.hasCredentials ? 'NOT SET' : c.released ? 'RELEASED' : c.releaseMode === 'scheduled' ? 'SCHEDULED' : 'PRIVATE';
  const cls =
    label === 'RELEASED'
      ? 'bg-success/10 text-success'
      : label === 'SCHEDULED'
        ? 'bg-warning/10 text-warning'
        : label === 'PRIVATE'
          ? 'bg-primary/10 text-primaryBright'
          : 'bg-slate-600/30 text-slate-400';
  return <span className={`badge ${cls}`}>{label}</span>;
}

function CredentialEditor({
  item,
  onDone,
  onNotice,
  onError,
}: {
  item: CredentialsOverviewItem;
  onDone: () => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [roomId, setRoomId] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [releaseMode, setReleaseMode] = useState<'manual' | 'immediate' | 'scheduled'>('manual');
  const [releaseAt, setReleaseAt] = useState('');
  const [visible, setVisible] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const data = await fetchAdminCredentials(item.matchId);
      setRoomId(data.credentials.roomId);
      setRoomPassword(data.credentials.roomPassword);
      setReleaseMode(data.status.releaseMode);
      setReleaseAt(data.status.releaseAt ? data.status.releaseAt.slice(0, 16) : '');
      setVisible(data.status.visible);
      setNote(data.status.note);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load credentials');
    } finally {
      setLoading(false);
    }
  }, [item.matchId, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      await saveCredentials(item.matchId, {
        roomId: roomId.trim(),
        roomPassword: roomPassword.trim(),
        releaseMode,
        releaseAt: releaseMode === 'scheduled' && releaseAt ? new Date(releaseAt).toISOString() : null,
        visible,
        note: note.trim(),
      });
      onNotice('Room credentials saved');
      await load();
      onDone();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="mt-3 text-slate-400">Loading credentials…</div>;

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-border bg-surface p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Room ID</label>
          <input className="input font-mono" value={roomId} onChange={(e) => setRoomId(e.target.value)} placeholder="e.g. 64251364" />
        </div>
        <div>
          <label className="label">Room password</label>
          <input className="input font-mono" value={roomPassword} onChange={(e) => setRoomPassword(e.target.value)} placeholder="Room password" />
        </div>
        <div>
          <label className="label">Release mode</label>
          <select className="input" value={releaseMode} onChange={(e) => setReleaseMode(e.target.value as typeof releaseMode)}>
            <option value="manual">Manual — stays private until released</option>
            <option value="immediate">Release immediately</option>
            <option value="scheduled">Scheduled — release at date/time</option>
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
            Visible to confirmed registered teams
          </label>
        ) : null}
        <div className="sm:col-span-2">
          <label className="label">Note (shown with credentials)</label>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Join room 5 minutes before start" />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary btn-sm" disabled={saving} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save credentials'}
        </button>
        <button
          className="btn-secondary btn-sm"
          onClick={async () => {
            try {
              await releaseCredentials(item.matchId, 'released by admin');
              onNotice('Credentials released — registered teams notified');
              await load();
              onDone();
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
              await revokeCredentials(item.matchId, 'revoked by admin');
              onNotice('Credentials revoked / hidden');
              await load();
              onDone();
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Revoke failed');
            }
          }}
        >
          Revoke / hide
        </button>
        <button className="btn-secondary btn-sm" onClick={onDone}>
          Close
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Credentials are encrypted at rest. Before release only admins can see them; after release only confirmed registered team
        leaders/members can see them on the match page.
      </p>
    </div>
  );
}

/** Room Credentials Management — dedicated admin section. */
export function MatchCredentialsPanel({ onNotice, onError }: { onNotice: (msg: string) => void; onError: (msg: string) => void }) {
  const [items, setItems] = useState<CredentialsOverviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await fetchCredentialsOverview());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load credentials');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = items.filter((i) => !filter || i.title.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="mt-4 space-y-4">
      <div className="card">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Room Credentials Management</h2>
            <p className="text-xs text-slate-400">
              Add Room ID &amp; password after match creation, keep them private, release manually or schedule the release.
              Registered teams are notified when credentials are released.
            </p>
          </div>
          <div className="flex gap-2">
            <input className="input w-56" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by match title" />
            <button className="btn-secondary btn-sm" onClick={() => void load()}>
              Refresh
            </button>
          </div>
        </div>
      </div>

      <div className="card overflow-x-auto">
        {loading ? (
          <div className="text-slate-400">Loading…</div>
        ) : visible.length === 0 ? (
          <div className="text-slate-400">No matches found.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-400">
              <tr>
                <th className="pb-2">Match</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Schedule</th>
                <th className="pb-2">Teams</th>
                <th className="pb-2">Credentials</th>
                <th className="pb-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.map((item) => (
                <tr key={item.matchId} className="align-top">
                  <td className="py-2 font-semibold">{item.title}</td>
                  <td className="py-2 text-slate-300">{item.status}</td>
                  <td className="py-2 text-xs text-slate-400">
                    {item.schedule.matchDate ? `${item.schedule.matchDate.slice(0, 10)} ${item.schedule.startTime}` : item.schedule.startTime || '—'}
                  </td>
                  <td className="py-2">{item.registeredTeams}</td>
                  <td className="py-2">
                    <StatusPill item={item} />
                    {item.credentials.releaseAt ? (
                      <div className="mt-1 text-[11px] text-slate-500">Release: {fmt(item.credentials.releaseAt)}</div>
                    ) : null}
                  </td>
                  <td className="py-2">
                    <button className="btn-secondary btn-sm" onClick={() => setOpenId(openId === item.matchId ? null : item.matchId)}>
                      {openId === item.matchId ? 'Close' : 'Manage'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {openId ? (
        <CredentialEditor
          key={openId}
          item={items.find((i) => i.matchId === openId)!}
          onDone={() => {
            void load();
          }}
          onNotice={onNotice}
          onError={onError}
        />
      ) : null}
    </div>
  );
}