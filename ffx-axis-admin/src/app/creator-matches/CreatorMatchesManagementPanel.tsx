'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { Notice, PageHeader } from '@/lib/components';
import { setCreatorMatchPermission } from '@/lib/match-api';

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
const FIELD_KEYS = [
  'title', 'description', 'coverImageUrl', 'competitionType', 'gameMode', 'map', 'teamMode',
  'registrationType', 'maxPlayers', 'maxTeams', 'matchDate', 'startTime', 'registrationClosesAt',
  'rulesText', 'announcement',
];

export function CreatorMatchesManagementPanel() {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [typesText, setTypesText] = useState('');
  const [uid, setUid] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      const cfg = await apiRequest<{ config: Config }>('/api/admin/creator-matches/config');
      setConfig({ ...cfg.config, maxMatchesPerCreator: cfg.config.maxMatchesPerCreator ?? 0 });
      setTypesText((cfg.config.allowedTypes ?? []).join(', '));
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

  const setPermission = async (allowed: boolean) => {
    if (!uid.trim()) {
      setError('Enter a creator user ID first.');
      return;
    }
    try {
      await setCreatorMatchPermission(uid.trim(), allowed);
      setNotice(`Creator match permission ${allowed ? 'enabled' : 'disabled'} for ${uid.trim()}`);
      setUid('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };

  return (
    <>
      <PageHeader title="Creator Policy & Access" subtitle="Set creator-wide limits, form visibility, and user permissions. Manage individual creator matches from All Matches." action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>} />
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
        <h2 className="text-lg font-bold">Creator account access</h2>
        <p className="text-xs text-slate-400">Block or restore a user’s ability to create future creator matches. Existing matches stay manageable from All Matches.</p>
        <div className="flex flex-wrap gap-2">
          <input className="input max-w-md" placeholder="Creator user ID (UID)" value={uid} onChange={(e) => setUid(e.target.value)} />
          <button className="btn-secondary" onClick={() => void setPermission(true)}>Enable</button>
          <button className="btn-secondary" onClick={() => void setPermission(false)}>Disable</button>
        </div>
      </div>

    </>
  );
}