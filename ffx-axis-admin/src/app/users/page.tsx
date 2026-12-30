'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';

interface AdminUserRow {
  uid: string;
  email: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  role: string;
  avatar: string;
  isActive: boolean;
  profileCompleted: boolean;
  createdAt: string | null;
}

interface DeletionRecord {
  status: 'completed';
  completedAt: string | null;
  requestedBy: string | null;
  actorEmail: string;
  reason: string;
  removed: Record<string, number>;
}

export default function UsersAdminPage() {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [selected, setSelected] = useState<AdminUserRow | null>(null);
  const [deletion, setDeletion] = useState<DeletionRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [typedConfirm, setTypedConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  const search = useCallback(async (q: string) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      params.set('limit', '25');
      const data = await apiRequest<{ users: AdminUserRow[] }>(`/api/admin/users?${params.toString()}`);
      setUsers(data.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to search users');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void search('');
  }, [search]);

  const openUser = async (user: AdminUserRow) => {
    setSelected(user);
    setDeletion(null);
    setConfirming(false);
    setReason('');
    setTypedConfirm('');
    setSuccess(null);
    setDetailLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ user: AdminUserRow | null; deletion: DeletionRecord | null }>(
        `/api/admin/users/${encodeURIComponent(user.uid)}`,
      );
      if (data.user) setSelected(data.user);
      setDeletion(data.deletion);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load account');
    } finally {
      setDetailLoading(false);
    }
  };

  const deleteAccount = async () => {
    if (!selected) return;
    if (typedConfirm.trim().toLowerCase() !== 'delete') {
      setError('Type DELETE to confirm this permanent action.');
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      const result = await apiRequest<{ deleted: boolean; removed: Record<string, number>; alreadyDeleted?: boolean }>(
        `/api/admin/users/${encodeURIComponent(selected.uid)}`,
        { method: 'DELETE', body: { reason: reason.trim() || 'Deleted by admin' } },
      );
      setSuccess(
        `Account ${selected.email || selected.username || selected.uid} deleted. ${result.alreadyDeleted ? 'The account had already been removed.' : `Removed: ${Object.entries(result.removed)
          .map(([k, v]) => `${k} (${v})`)
          .join(', ')}`
        }`,
      );
      setDeletion({
        status: 'completed',
        completedAt: new Date().toISOString(),
        requestedBy: 'admin',
        actorEmail: '',
        reason: reason.trim(),
        removed: result.removed,
      });
      setConfirming(false);
      setTypedConfirm('');
      setSelected(null);
      setDeletion(null);
      await search(query);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account deletion failed');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Users & Account Deletion"
        subtitle="Find users, review account details and permanently delete accounts (GDPR / Play Store)"
      />

      {error ? <Notice kind="error">{error}</Notice> : null}
      {success ? <Notice kind="success">{success}</Notice> : null}

      <form
        className="mt-4 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search(query);
        }}
      >
        <input
          className="input flex-1"
          placeholder="Search by email, username, IGN or game UID"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="btn-primary" disabled={loading}>
          {loading ? 'Searching…' : 'Search'}
        </button>
      </form>

      <div className="card mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-400">
            <tr>
              <th className="pb-2">User</th>
              <th className="pb-2">Email</th>
              <th className="pb-2">IGN / UID</th>
              <th className="pb-2">Role</th>
              <th className="pb-2">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {users.map((u) => (
              <tr key={u.uid}>
                <td className="py-2">
                  <div className="font-semibold text-slate-200">{u.realName || u.username || '(no name)'}</div>
                  <div className="text-xs text-slate-500">@{u.username || '—'} · {u.uid}</div>
                </td>
                <td className="py-2 text-slate-400">{u.email || '—'}</td>
                <td className="py-2 text-slate-400">
                  {u.ign || '—'} / {u.gameUid || '—'}
                </td>
                <td className="py-2 text-slate-400">{u.role}</td>
                <td className="py-2">
                  <button className="btn-secondary btn-sm" onClick={() => void openUser(u)}>
                    View
                  </button>
                </td>
              </tr>
            ))}
            {!loading && users.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-4 text-slate-400">
                  No users found.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {selected ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
          <div className="card max-h-[88vh] w-full max-w-xl overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Account details</h2>
                <p className="text-xs text-slate-500">{selected.uid}</p>
              </div>
              <button className="btn-secondary btn-sm" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <Info label="Name" value={selected.realName || '—'} />
              <Info label="Username" value={selected.username ? `@${selected.username}` : '—'} />
              <Info label="Email" value={selected.email || '—'} />
              <Info label="Role" value={selected.role} />
              <Info label="In-game name" value={selected.ign || '—'} />
              <Info label="Game UID" value={selected.gameUid || '—'} />
              <Info label="Profile complete" value={selected.profileCompleted ? 'Yes' : 'No'} />
              <Info label="Active" value={selected.isActive ? 'Yes' : 'No'} />
              <Info
                label="Created"
                value={selected.createdAt ? new Date(selected.createdAt).toLocaleString() : '—'}
              />
            </dl>

            {detailLoading ? <div className="mt-4 text-sm text-slate-400">Checking deletion status…</div> : null}

            {deletion ? (
              <div className="mt-4 rounded-lg bg-danger/10 p-3 text-sm text-danger">
                <div className="font-bold">Account deletion completed</div>
                <div className="mt-1 text-xs">
                  {deletion.completedAt ? new Date(deletion.completedAt).toLocaleString() : ''} · requested by{' '}
                  {deletion.requestedBy || 'admin'}
                </div>
                {deletion.reason ? <div className="mt-1 text-xs">Reason: {deletion.reason}</div> : null}
                <div className="mt-2 break-words text-xs">
                  {Object.entries(deletion.removed ?? {})
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(', ') || 'No records recorded'}
                </div>
              </div>
            ) : null}

            {!deletion && !confirming ? (
              <div className="mt-5">
                <button className="btn-danger" onClick={() => setConfirming(true)} disabled={detailLoading}>
                  Initiate account deletion
                </button>
                <p className="mt-2 text-xs text-slate-500">
                  Permanently deletes the Firebase Auth account, profile, team membership (leadership is transferred
                  when possible), match registrations, chats, posts, reports, notifications, device tokens and uploaded
                  media.
                </p>
              </div>
            ) : null}

            {!deletion && confirming ? (
              <div className="mt-5 rounded-lg border border-danger/40 bg-danger/5 p-4">
                <h3 className="font-bold text-danger">Confirm permanent deletion</h3>
                <p className="mt-1 text-xs text-slate-400">
                  This cannot be undone. Shared records (like match results) are preserved without personal details.
                </p>
                <label className="label mt-3">Reason (optional)</label>
                <input
                  className="input"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. User request via support"
                  maxLength={240}
                />
                <label className="label mt-3">Type DELETE to confirm</label>
                <input
                  className="input"
                  value={typedConfirm}
                  onChange={(e) => setTypedConfirm(e.target.value)}
                  placeholder="DELETE"
                  autoCapitalize="characters"
                />
                <div className="mt-4 flex gap-2">
                  <button
                    className="btn-secondary flex-1"
                    onClick={() => {
                      setConfirming(false);
                      setTypedConfirm('');
                    }}
                    disabled={deleting}
                  >
                    Cancel
                  </button>
                  <button className="btn-danger flex-1" onClick={() => void deleteAccount()} disabled={deleting}>
                    {deleting ? 'Deleting…' : 'Delete forever'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </AdminShell>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase text-slate-500">{label}</dt>
      <dd className="break-words font-semibold text-slate-200">{value}</dd>
    </div>
  );
}