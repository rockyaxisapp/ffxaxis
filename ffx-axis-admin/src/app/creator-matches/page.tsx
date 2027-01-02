'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import { releaseCredentials, saveCredentials, saveMatchResult, setResultStatus, fetchAdminCredentials } from '@/lib/match-api';

interface FieldCfg {
  enabled: boolean;
  required: boolean;
  label?: string;
}
interface Config {
  enabled: boolean;
  allowedTypes: string[];
  fields: Record<string, FieldCfg>;
  requireApproval: boolean;
  maxMatchesPerCreator?: number;
}
interface CreatorMatch {
  id: string;
  title: string;
  status: string;
  competitionType?: string;
  ownerUid?: string;
  creatorName?: string;
  registeredTeams?: number;
  registeredPlayers?: number;
}

const FIELD_KEYS = [
  'title', 'description', 'coverImageUrl', 'competitionType', 'gameMode', 'map', 'teamMode',
  'registrationType', 'maxPlayers', 'maxTeams', 'matchDate', 'startTime', 'registrationClosesAt',
  'rulesText', 'announcement',
];

export default function CreatorMatchesAdminPage() {
  const [config, setConfig] = useState<Config | null>(null);
  const [matches, setMatches] = useState<CreatorMatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [typesText, setTypesText] = useState('');
  const [uid, setUid] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [credRoomId, setCredRoomId] = useState('');
  const [credPassword, setCredPassword] = useState('');
  const [credStatus, setCredStatus] = useState<{ hasCredentials: boolean; released: boolean; releaseAt: string | null } | null>(null);
  const [winTitle, setWinTitle] = useState('');
  const [winDesc, setWinDesc] = useState('');

  const openManage = async (id: string) => {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    setCredStatus(null);
    try {
      const data = await fetchAdminCredentials(id);
      setCredStatus(data.status as unknown as { hasCredentials: boolean; released: boolean; releaseAt: string | null });
      setCredRoomId(data.credentials?.roomId ?? '');
      setCredPassword(data.credentials?.roomPassword ?? '');
    } catch {
      setCredStatus(null);
    }
  };

  const saveCreds = async (id: string) => {
    if (!credRoomId.trim() || !credPassword.trim()) { setError('Enter Room ID and Password'); return; }
    try {
      await saveCredentials(id, { roomId: credRoomId.trim(), roomPassword: credPassword.trim(), releaseMode: 'manual', releaseAt: null, visible: false, note: '' });
      setNotice('Credentials saved (not released)');
      await openManage(id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Save failed'); }
  };

  const releaseCreds = async (id: string) => {
    try {
      await releaseCredentials(id, 'Admin release');
      setNotice('Credentials released');
      setCredStatus((s) => (s ? { ...s, released: true } : s));
    } catch (err) { setError(err instanceof Error ? err.message : 'Release failed'); }
  };

  const publishResult = async (id: string) => {
    if (!winTitle.trim()) { setError('Enter a winner title'); return; }
    try {
      await saveMatchResult(id, { winner: { teamId: '', winnerName: winTitle.trim(), title: 'Champion', customTeamName: winTitle.trim(), description: winDesc.trim(), customTeamImage: '' }, runnerUpTeamId: '', thirdPlaceTeamId: '', notes: winDesc.trim(), media: [], disputeWindowHours: 48 });
      await setResultStatus(id, 'publish', 'Admin published');
      setNotice('Result published');
      setWinTitle(''); setWinDesc('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Publish failed'); }
  };

  const load = useCallback(async () => {
    setError(null);
    try {
      const [cfg, list] = await Promise.all([
        apiRequest<{ config: Config }>('/api/admin/creator-matches/config'),
        apiRequest<{ matches: CreatorMatch[] }>('/api/admin/creator-matches').catch(() => ({ matches: [] })),
      ]);
      setConfig({ ...cfg.config, maxMatchesPerCreator: cfg.config.maxMatchesPerCreator ?? 0 });
      setTypesText((cfg.config.allowedTypes ?? []).join(', '));
      setMatches(list.matches ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!config) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const allowedTypes = typesText.split(',').map((s) => s.trim()).filter(Boolean);
      await apiRequest('/api/admin/creator-matches/config', {
        method: 'PATCH',
        body: {
          enabled: config.enabled,
          allowedTypes,
          fields: config.fields,
          requireApproval: config.requireApproval,
          maxMatchesPerCreator: config.maxMatchesPerCreator ?? 0,
        },
      });
      setNotice('Creator match configuration saved');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const setField = (key: string, patch: Partial<FieldCfg>) => {
    if (!config) return;
    setConfig({ ...config, fields: { ...config.fields, [key]: { ...(config.fields[key] ?? { enabled: true, required: false }), ...patch } } });
  };

  const moderate = async (id: string, status: string) => {
    try {
      await apiRequest(`/api/admin/creator-matches/${id}/status`, { method: 'POST', body: { status, reason: 'Admin moderation' } });
      setNotice(`Match ${status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const setPermission = async (allowed: boolean) => {
    if (!uid.trim()) return;
    try {
      await apiRequest(`/api/admin/creator-matches/users/${uid.trim()}/permission`, { method: 'POST', body: { allowed } });
      setNotice(`Creator match permission ${allowed ? 'enabled' : 'disabled'} for ${uid.trim()}`);
      setUid('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader title="Creators Matches" subtitle="Configure the creator form, moderate creator-hosted matches" action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>} />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      {config ? (
        <div className="card mt-4 space-y-3">
          <h2 className="text-lg font-bold">Creation form configuration</h2>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={config.enabled} onChange={(e) => setConfig({ ...config, enabled: e.target.checked })} />Creator matches enabled</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={config.requireApproval} onChange={(e) => setConfig({ ...config, requireApproval: e.target.checked })} />Require admin approval before going live</label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            Maximum matches per creator (0 = unlimited)
            <input type="number" min={0} max={10000} className="input" style={{ width: 110 }} value={config.maxMatchesPerCreator ?? 0} onChange={(e) => setConfig({ ...config, maxMatchesPerCreator: Number(e.target.value) || 0 })} />
          </label>
          <div>
            <label className="label">Allowed creator match types (comma separated)</label>
            <input className="input" value={typesText} onChange={(e) => setTypesText(e.target.value)} placeholder="fun, giveaway" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr><th className="p-1 text-left">Field</th><th className="p-1">Enabled</th><th className="p-1">Required</th><th className="p-1 text-left">Custom label</th></tr>
              </thead>
              <tbody>
                {FIELD_KEYS.map((key) => {
                  const f = config.fields[key] ?? { enabled: true, required: false };
                  return (
                    <tr key={key}>
                      <td className="p-1 font-semibold">{key}</td>
                      <td className="p-1 text-center"><input type="checkbox" checked={f.enabled !== false} onChange={(e) => setField(key, { enabled: e.target.checked })} /></td>
                      <td className="p-1 text-center"><input type="checkbox" checked={f.required === true} onChange={(e) => setField(key, { required: e.target.checked })} /></td>
                      <td className="p-1"><input className="input" value={f.label ?? ''} onChange={(e) => setField(key, { label: e.target.value })} placeholder={key} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button className="btn-primary" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save configuration'}</button>
        </div>
      ) : null}

      <div className="card mt-4 space-y-2">
        <h2 className="text-lg font-bold">Creator match permission</h2>
        <p className="text-xs text-slate-400">Disable or restore creator-match creation for a specific user (by UID).</p>
        <div className="flex gap-2">
          <input className="input" placeholder="User UID" value={uid} onChange={(e) => setUid(e.target.value)} />
          <button className="btn-secondary" onClick={() => void setPermission(true)}>Enable</button>
          <button className="btn-secondary" onClick={() => void setPermission(false)}>Disable</button>
        </div>
      </div>

      <div className="card mt-4 space-y-2">
        <h2 className="text-lg font-bold">Creator matches ({matches.length})</h2>
        {matches.length === 0 ? <p className="text-xs text-slate-400">No creator matches yet.</p> : null}
        {matches.map((m) => (
          <div key={m.id} className="flex items-center justify-between rounded border border-white/10 px-3 py-2 text-sm">
            <div>
              <div className="font-semibold">{m.title} <span className="badge">{m.competitionType || 'creator'}</span></div>
              <div className="text-xs opacity-70">{m.status} · by {m.creatorName || m.ownerUid || '—'} · {m.registeredTeams ?? 0} teams / {m.registeredPlayers ?? 0} players</div>
            </div>
            <div className="flex gap-2">
              <button className="btn-secondary btn-sm" onClick={() => void openManage(m.id)}>{openId === m.id ? 'Close' : 'Manage'}</button>
              <button className="btn-secondary btn-sm" onClick={() => void moderate(m.id, 'cancelled')}>Cancel</button>
              <button className="btn-secondary btn-sm" onClick={() => void moderate(m.id, 'archived')}>Archive</button>
            </div>
            {openId === m.id ? (
              <div className="mt-2 w-full space-y-2 rounded border border-white/10 p-3">
                <div className="text-xs opacity-70">
                  Credentials: {credStatus?.hasCredentials ? (credStatus.released ? `Released${credStatus.releaseAt ? ` ${new Date(credStatus.releaseAt).toLocaleString()}` : ''}` : 'Saved — not released') : 'Not added'}
                </div>
                <div className="flex flex-wrap gap-2">
                  <input className="input" placeholder="Room ID" value={credRoomId} onChange={(e) => setCredRoomId(e.target.value)} />
                  <input className="input" placeholder="Password" value={credPassword} onChange={(e) => setCredPassword(e.target.value)} />
                  <button className="btn-secondary btn-sm" onClick={() => void saveCreds(m.id)}>Save credentials</button>
                  <button className="btn-primary btn-sm" onClick={() => void releaseCreds(m.id)}>Release</button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input className="input" placeholder="Winner title" value={winTitle} onChange={(e) => setWinTitle(e.target.value)} />
                  <input className="input" placeholder="Winner description" value={winDesc} onChange={(e) => setWinDesc(e.target.value)} />
                  <button className="btn-primary btn-sm" onClick={() => void publishResult(m.id)}>Publish result</button>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </AdminShell>
  );
}