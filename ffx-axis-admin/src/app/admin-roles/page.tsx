'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';

interface AdminUser {
  uid: string;
  username: string;
  email: string;
  realName: string;
  role: string;
  protectedPrimary: boolean;
}

interface RoleChange {
  id: string;
  uid: string;
  username: string;
  fromRole: string;
  toRole: string;
  changedByEmail: string;
  changedAt: string | null;
  reason: string;
}

export default function AdminRolesPage() {
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [changes, setChanges] = useState<RoleChange[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<'admin' | 'moderator' | 'user'>('admin');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [adminsData, changesData] = await Promise.all([
        apiRequest<{ admins: AdminUser[] }>('/api/admin/users/admins'),
        apiRequest<{ changes: RoleChange[] }>('/api/admin/users/role-changes?limit=50').catch(() => ({ changes: [] })),
      ]);
      setAdmins(adminsData.admins);
      setChanges(changesData.changes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin roles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const assign = async (targetUsername: string, targetRole: 'admin' | 'moderator' | 'user') => {
    if (!targetUsername.trim()) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest('/api/admin/users/roles', {
        method: 'POST',
        body: { username: targetUsername.trim(), role: targetRole, reason: reason.trim() },
      });
      setSuccess(`@${targetUsername.trim()} is now ${targetRole}.`);
      setUsername('');
      setReason('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change role');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Admin Role Management"
        subtitle="Super admins can assign or revoke admin/moderator roles by username"
        action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>}
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {success ? <Notice kind="success">{success}</Notice> : null}

      <div className="card mt-4">
        <h3 className="card-title">Assign a role</h3>
        <div className="mt-3 flex flex-wrap gap-3">
          <input
            className="input"
            placeholder="Username (without @)"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={busy}
          />
          <select className="input" value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'moderator' | 'user')} disabled={busy}>
            <option value="admin">admin</option>
            <option value="moderator">moderator</option>
            <option value="user">user (revoke)</option>
          </select>
          <input className="input" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} />
          <button className="btn-primary" onClick={() => void assign(username, role)} disabled={busy || !username.trim()}>
            {busy ? 'Saving…' : 'Save Role'}
          </button>
        </div>
        <p className="mt-2 text-xs opacity-70">
          Only super admins (configured via SUPER_ADMIN_EMAILS / PRIMARY_SUPER_ADMIN) can change roles. The primary super admin is protected.
        </p>
      </div>

      <div className="card mt-4">
        <h3 className="card-title">Current admins & moderators</h3>
        {loading ? (
          <p className="mt-3 opacity-70">Loading…</p>
        ) : admins.length === 0 ? (
          <p className="mt-3 opacity-70">No admin or moderator accounts.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {admins.map((a) => (
              <div key={a.uid} className="flex items-center justify-between rounded border border-white/10 px-3 py-2">
                <div>
                  <div className="font-semibold">
                    @{a.username || a.realName || a.uid}
                    {a.protectedPrimary ? ' · primary super-admin (protected)' : ''}
                  </div>
                  <div className="text-xs opacity-70">{a.email}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="badge">{a.role}</span>
                  {a.protectedPrimary ? null : (
                    <>
                      <button className="btn-secondary" disabled={busy} onClick={() => void assign(a.username, 'moderator')}>
                        Make moderator
                      </button>
                      <button className="btn-secondary" disabled={busy} onClick={() => void assign(a.username, 'user')}>
                        Revoke
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card mt-4">
        <h3 className="card-title">Role change history</h3>
        {changes.length === 0 ? (
          <p className="mt-3 opacity-70">No changes recorded yet.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {changes.map((c) => (
              <div key={c.id} className="rounded border border-white/10 px-3 py-2 text-sm">
                <strong>@{c.username}</strong>: {c.fromRole} → {c.toRole}
                <div className="text-xs opacity-70">
                  by {c.changedByEmail || 'admin'} · {c.changedAt ? new Date(c.changedAt).toLocaleString() : ''} {c.reason ? `· ${c.reason}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
