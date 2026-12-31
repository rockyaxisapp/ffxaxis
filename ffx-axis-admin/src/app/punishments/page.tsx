'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';

interface TeamRow {
  id: string;
  name: string;
  teamIdCode: string;
  categoryName: string;
}

interface Punishment {
  id: string;
  teamId: string;
  teamName: string;
  type: string;
  reason: string;
  startsAt: string | null;
  expiresAt: string | null;
  active: boolean;
  expired: boolean;
  createdAt: string | null;
  createdByEmail: string;
  revokedAt: string | null;
}

const TYPES: { value: string; label: string }[] = [
  { value: 'no_register', label: 'Cannot register for matches' },
  { value: 'no_leave_or_modify', label: 'Cannot leave / change members' },
  { value: 'no_delete', label: 'Cannot delete the team' },
  { value: 'team_readonly', label: 'Team read-only' },
];

export default function PunishmentsPage() {
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [teamQuery, setTeamQuery] = useState('');
  const [teamId, setTeamId] = useState('');
  const [type, setType] = useState('no_register');
  const [reason, setReason] = useState('');
  const [durationHours, setDurationHours] = useState('24');
  const [punishments, setPunishments] = useState<Punishment[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadPunishments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ punishments: Punishment[] }>(`/api/admin/esports/punishments`);
      setPunishments(data.punishments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load punishments');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPunishments();
  }, [loadPunishments]);

  const searchTeams = async () => {
    setError(null);
    try {
      const params = new URLSearchParams();
      if (teamQuery.trim()) params.set('q', teamQuery.trim());
      params.set('limit', '25');
      const data = await apiRequest<{ teams: TeamRow[] }>(`/api/admin/esports/teams?${params.toString()}`);
      setTeams(data.teams);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Team search failed');
    }
  };

  const create = async () => {
    if (!teamId) {
      setError('Select a team first');
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const hours = Number(durationHours);
      await apiRequest(`/api/admin/esports/teams/${teamId}/punishments`, {
        method: 'POST',
        body: {
          type,
          reason: reason.trim(),
          ...(Number.isFinite(hours) && hours > 0 ? { durationHours: hours } : {}),
        },
      });
      setSuccess('Restriction applied.');
      setReason('');
      await loadPunishments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply restriction');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/admin/esports/punishments/${id}/revoke`, { method: 'POST' });
      await loadPunishments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke');
    } finally {
      setBusy(false);
    }
  };

  const extend = async (id: string) => {
    const input = typeof window !== 'undefined' ? window.prompt('New expiry date (ISO e.g. 2027-01-01T00:00:00.000Z)') : null;
    if (!input) return;
    setBusy(true);
    try {
      await apiRequest(`/api/admin/esports/punishments/${id}/extend`, {
        method: 'PATCH',
        body: { expiresAt: new Date(input).toISOString() },
      });
      await loadPunishments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not extend');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Team Punishments"
        subtitle="Apply time-limited restrictions to teams (enforced on the backend)"
        action={<button className="btn-secondary" onClick={() => void loadPunishments()}>Refresh</button>}
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {success ? <Notice kind="success">{success}</Notice> : null}

      <div className="card mt-4">
        <h3 className="card-title">Apply a restriction</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          <input className="input" placeholder="Search team (name / Team ID)" value={teamQuery} onChange={(e) => setTeamQuery(e.target.value)} />
          <button className="btn-secondary" onClick={() => void searchTeams()}>Search</button>
        </div>
        {teams.length > 0 ? (
          <select className="input mt-2" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">Select a team…</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.teamIdCode || t.id})
              </option>
            ))}
          </select>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
            {TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
          <input className="input" placeholder="Duration in hours" value={durationHours} onChange={(e) => setDurationHours(e.target.value)} />
          <input className="input" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn-primary" onClick={() => void create()} disabled={busy || !teamId || reason.trim().length < 2}>
            {busy ? 'Applying…' : 'Apply Restriction'}
          </button>
        </div>
      </div>

      <div className="card mt-4">
        <h3 className="card-title">Punishment history</h3>
        {loading ? (
          <p className="mt-3 opacity-70">Loading…</p>
        ) : punishments.length === 0 ? (
          <p className="mt-3 opacity-70">No punishments recorded yet.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {punishments.map((p) => (
              <div key={p.id} className="rounded border border-white/10 px-3 py-2">
                <div className="flex items-center justify-between">
                  <div className="font-semibold">
                    {p.teamName || p.teamId} · {TYPES.find((t) => t.value === p.type)?.label ?? p.type}
                  </div>
                  <span className="badge">{p.active ? 'active' : p.expired ? 'expired' : p.revokedAt ? 'revoked' : 'scheduled'}</span>
                </div>
                <div className="text-xs opacity-70">
                  {p.reason} · expires {p.expiresAt ? new Date(p.expiresAt).toLocaleString() : 'never'} · by {p.createdByEmail || 'admin'}
                </div>
                {p.active ? (
                  <div className="mt-2 flex gap-2">
                    <button className="btn-secondary" disabled={busy} onClick={() => void extend(p.id)}>Extend</button>
                    <button className="btn-secondary" disabled={busy} onClick={() => void revoke(p.id)}>Revoke</button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
