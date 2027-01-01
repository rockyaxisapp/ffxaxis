'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';

interface AdminGroup {
  conversationId: string;
  name: string;
  description: string;
  visibility: string;
  visibilityMode?: string | null;
  rankAccess?: Record<string, string> | null;
  defaultRankAccess?: string | null;
  rolePermissions?: Record<string, string[]> | null;
  memberPermissionOverrides?: Record<string, string[]> | null;
  maxMembers?: number | null;
  requireApproval?: boolean | null;
  publicCanViewAnnouncements?: boolean | null;
  coverImageUrl?: string | null;
  category?: string | null;
  links?: { label: string; url: string }[] | null;
  socials?: Record<string, string> | null;
  status?: string | null;
  memberCount: number;
}

interface RankRow {
  id: string;
  name: string;
}

const VISIBILITY_MODES = ['', 'public', 'private', 'restricted', 'invite_only', 'approval'] as const;
const RANK_ACCESS = ['', 'hidden', 'view_only', 'view_join_approval', 'join_auto', 'full'] as const;
const ROLES = ['owner', 'admin', 'manager', 'moderator', 'member'] as const;
const PERMISSIONS = [
  'send_messages', 'delete_messages', 'edit_others_messages', 'pin_messages', 'publish_announcements',
  'add_remove_members', 'approve_join_requests', 'invite_members', 'manage_group_info',
  'manage_roles_permissions', 'share_matches', 'manage_settings',
] as const;

export default function AdvancedGroupsPage() {
  const [groups, setGroups] = useState<AdminGroup[]>([]);
  const [ranks, setRanks] = useState<RankRow[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [group, setGroup] = useState<AdminGroup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [rankAccess, setRankAccess] = useState<Record<string, string>>({});
  const [defaultRankAccess, setDefaultRankAccess] = useState('');
  const [visibilityMode, setVisibilityMode] = useState('');
  const [maxMembers, setMaxMembers] = useState('0');
  const [requireApproval, setRequireApproval] = useState(false);
  const [publicCanViewAnnouncements, setPublicCanViewAnnouncements] = useState(false);
  const [status, setStatus] = useState('active');
  const [rolePermissions, setRolePermissions] = useState<Record<string, string[]>>({});
  const [customRoles, setCustomRoles] = useState<string[]>([]);
  const [newRoleName, setNewRoleName] = useState('');
  const [overrideUid, setOverrideUid] = useState('');
  const [overridePerms, setOverridePerms] = useState('');
  const [requests, setRequests] = useState<{ id: string; username: string; message: string; status: string }[]>([]);
  const [members, setMembers] = useState<{ userId: string; role: string; muted: boolean; username: string; realName: string; avatar: string }[]>([]);
  const [roleUsername, setRoleUsername] = useState('');
  const [roleValue, setRoleValue] = useState('member');

  const load = useCallback(async () => {
    setError(null);
    try {
      const [groupsData, ranksData] = await Promise.all([
        apiRequest<{ groups: AdminGroup[] }>('/api/admin/chats/groups'),
        apiRequest<{ categories: RankRow[] }>('/api/admin/esports/categories').catch(() => ({ categories: [] })),
      ]);
      setGroups(groupsData.groups);
      setRanks(ranksData.categories ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const loadGroup = useCallback(async (conversationId: string) => {
    setSelected(conversationId);
    setError(null);
    const g = groups.find((x) => x.conversationId === conversationId) ?? null;
    setGroup(g);
    if (!g) return;
    setRankAccess(g.rankAccess ?? {});
    setDefaultRankAccess(g.defaultRankAccess ?? '');
    setVisibilityMode(g.visibilityMode ?? '');
    setMaxMembers(String(g.maxMembers ?? 0));
    setRequireApproval(Boolean(g.requireApproval));
    setPublicCanViewAnnouncements(Boolean(g.publicCanViewAnnouncements));
    setStatus(g.status ?? 'active');
    setRolePermissions((g as { rolePermissions?: Record<string, string[]> }).rolePermissions ?? {});
    setCustomRoles((g as { customRoles?: string[] }).customRoles ?? []);
    try {
      const data = await apiRequest<{ requests: typeof requests }>(`/api/admin/chats/groups/${conversationId}/join-requests`);
      setRequests(data.requests ?? []);
    } catch {
      setRequests([]);
    }
    try {
      const m = await apiRequest<{ members: typeof members }>(`/api/admin/chats/groups/${conversationId}/members`);
      setMembers(m.members ?? []);
    } catch {
      setMembers([]);
    }
  }, [groups]);

  const save = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/chats/groups/${selected}/advanced`, {
        method: 'PATCH',
        body: {
          visibilityMode: visibilityMode || undefined,
          rankAccess,
          defaultRankAccess: defaultRankAccess || undefined,
          rolePermissions,
          customRoles,
          maxMembers: Number(maxMembers) || 0,
          requireApproval,
          publicCanViewAnnouncements,
          status: status || undefined,
        },
      });
      setNotice('Advanced group settings saved');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const togglePermission = (role: string, perm: string) => {
    setRolePermissions((prev) => {
      const current = prev[role] ?? [];
      const next = current.includes(perm) ? current.filter((p) => p !== perm) : [...current, perm];
      return { ...prev, [role]: next };
    });
  };

  const decide = async (requestId: string, decision: 'approved' | 'rejected') => {
    try {
      await apiRequest(`/api/admin/chats/groups/join-requests/${requestId}/decide`, { method: 'POST', body: { decision } });
      setNotice(`Request ${decision}`);
      if (selected) await loadGroup(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision failed');
    }
  };

  const assignRole = async () => {
    if (!selected || !roleUsername.trim()) return;
    try {
      await apiRequest(`/api/admin/chats/groups/${selected}/roles`, { method: 'POST', body: { username: roleUsername.trim(), role: roleValue } });
      setNotice(`@${roleUsername.trim()} → ${roleValue}`);
      setRoleUsername('');
      await loadGroup(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role assign failed');
    }
  };

  const assignRoleForUid = async (uid: string, role: string) => {
    if (!selected) return;
    try {
      await apiRequest(`/api/admin/chats/groups/${selected}/members/${uid}/role`, { method: 'POST', body: { role } });
      setNotice(`Role updated → ${role}`);
      await loadGroup(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed');
    }
  };

  const kickMember = async (uid: string) => {
    if (!selected) return;
    if (!window.confirm('Remove this member from the group?')) return;
    try {
      await apiRequest(`/api/admin/chats/groups/${selected}/members/${uid}`, { method: 'DELETE' });
      setNotice('Member removed');
      await loadGroup(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kick failed');
    }
  };

  const muteMember = async (uid: string, muted: boolean) => {
    if (!selected) return;
    try {
      await apiRequest(`/api/admin/chats/groups/${selected}/members/${uid}/mute`, { method: 'POST', body: { muted } });
      setNotice(muted ? 'Member muted' : 'Member unmuted');
      await loadGroup(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mute failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader title="Advanced Group Management" subtitle="Rank access, visibility, roles, join requests" action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>} />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="card mt-4">
        <label className="label">Select group</label>
        <select className="input" value={selected} onChange={(e) => void loadGroup(e.target.value)}>
          <option value="">Select a group…</option>
          {groups.map((g) => (
            <option key={g.conversationId} value={g.conversationId}>{g.name} ({g.memberCount})</option>
          ))}
        </select>
      </div>

      {group ? (
        <>
          <div className="card mt-4 space-y-3">
            <h2 className="text-lg font-bold">Access & visibility</h2>
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label className="label">Visibility mode</label>
                <select className="input" value={visibilityMode} onChange={(e) => setVisibilityMode(e.target.value)}>
                  {VISIBILITY_MODES.map((m) => <option key={m} value={m}>{m || '(legacy)'}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Default rank access</label>
                <select className="input" value={defaultRankAccess} onChange={(e) => setDefaultRankAccess(e.target.value)}>
                  {RANK_ACCESS.map((a) => <option key={a} value={a}>{a || '(mode default)'}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Max members (0 = unlimited)</label>
                <input className="input" value={maxMembers} onChange={(e) => setMaxMembers(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label">Per-rank access (admin-created team ranks)</label>
              <div className="mt-1 space-y-1">
                {ranks.map((r) => (
                  <div key={r.id} className="flex items-center gap-2">
                    <span className="w-40 text-sm">{r.name}</span>
                    <select
                      className="input"
                      value={rankAccess[r.id] ?? ''}
                      onChange={(e) => setRankAccess((p) => ({ ...p, [r.id]: e.target.value }))}
                    >
                      {RANK_ACCESS.map((a) => <option key={a} value={a}>{a || '(inherit default)'}</option>)}
                    </select>
                  </div>
                ))}
                {ranks.length === 0 ? <span className="text-xs text-slate-400">No team ranks found.</span> : null}
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={requireApproval} onChange={(e) => setRequireApproval(e.target.checked)} />Require approval to join</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={publicCanViewAnnouncements} onChange={(e) => setPublicCanViewAnnouncements(e.target.checked)} />Non-members can view announcements</label>
              <div className="flex items-center gap-2">
                <span className="label">Status</span>
                <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="active">active</option>
                  <option value="inactive">inactive</option>
                  <option value="archived">archived</option>
                </select>
              </div>
            </div>
          </div>

          <div className="card mt-4 space-y-2">
            <h2 className="text-lg font-bold">Role permissions</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="text-left p-1">Role</th>
                    {PERMISSIONS.map((p) => <th key={p} className="p-1 rotate-0 whitespace-nowrap">{p.replace(/_/g, ' ')}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {[...ROLES, ...customRoles].map((role) => (
                    <tr key={role}>
                      <td className="p-1 font-semibold">{role}</td>
                      {PERMISSIONS.map((perm) => (
                        <td key={perm} className="p-1 text-center">
                          <input type="checkbox" checked={(rolePermissions[role] ?? []).includes(perm)} onChange={() => togglePermission(role, perm)} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2">
              <input className="input" placeholder="New custom role name (e.g. VIP, Scout)" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} />
              <button
                className="btn-secondary"
                onClick={() => {
                  const name = newRoleName.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
                  if (!name || customRoles.includes(name) || (ROLES as readonly string[]).includes(name)) return;
                  setCustomRoles((c) => [...c, name]);
                  setNewRoleName('');
                }}
              >
                Add custom role
              </button>
            </div>
            <button className="btn-primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save group settings'}</button>
          </div>

          <div className="card mt-4 space-y-2">
            <h2 className="text-lg font-bold">Join requests (pending)</h2>
            {requests.length === 0 ? <p className="text-xs text-slate-400">No pending requests.</p> : null}
            {requests.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded border border-white/10 px-3 py-2 text-sm">
                <div>
                  <div className="font-semibold">@{r.username}</div>
                  <div className="text-xs opacity-70">{r.message}</div>
                </div>
                <div className="flex gap-2">
                  <button className="btn-primary btn-sm" onClick={() => void decide(r.id, 'approved')}>Approve</button>
                  <button className="btn-secondary btn-sm" onClick={() => void decide(r.id, 'rejected')}>Reject</button>
                </div>
              </div>
            ))}
          </div>

          <div className="card mt-4 space-y-2">
            <h2 className="text-lg font-bold">Members ({members.length})</h2>
            {members.length === 0 ? <p className="text-xs text-slate-400">No members.</p> : null}
            {members.map((m) => (
              <div key={m.userId} className="flex items-center justify-between rounded border border-white/10 px-3 py-2 text-sm">
                <div>
                  <div className="font-semibold">@{m.username || m.realName || m.userId}</div>
                  <div className="text-xs opacity-70">{m.realName} · {m.role}{m.muted ? ' · muted' : ''}</div>
                </div>
                <div className="flex gap-2">
                  <select
                    className="input"
                    value={m.role}
                    onChange={(e) => void assignRoleForUid(m.userId, e.target.value)}
                  >
                    {ROLES.filter((r) => r !== 'owner').map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <button className="btn-secondary btn-sm" onClick={() => void muteMember(m.userId, !m.muted)}>
                    {m.muted ? 'Unmute' : 'Mute'}
                  </button>
                  <button className="btn-secondary btn-sm" onClick={() => void kickMember(m.userId)}>Kick</button>
                </div>
              </div>
            ))}
          </div>

          <div className="card mt-4 space-y-2">
            <h2 className="text-lg font-bold">Per-member permission override</h2>
            <p className="text-xs text-slate-400">When set, these permissions REPLACE the member&apos;s role permissions. Comma-separated, e.g. send_messages,pin_messages</p>
            <div className="flex gap-2">
              <input className="input" placeholder="Member UID" value={overrideUid} onChange={(e) => setOverrideUid(e.target.value)} />
              <input className="input" placeholder="perms (comma) — leave empty to clear" value={overridePerms} onChange={(e) => setOverridePerms(e.target.value)} />
              <button
                className="btn-primary"
                onClick={async () => {
                  if (!selected || !overrideUid.trim()) return;
                  try {
                    const existing = { ...(group?.memberPermissionOverrides ?? {}) } as Record<string, string[]>;
                    const perms = overridePerms.split(',').map((s) => s.trim()).filter(Boolean);
                    if (perms.length === 0) delete existing[overrideUid.trim()];
                    else existing[overrideUid.trim()] = perms;
                    await apiRequest(`/api/admin/chats/groups/${selected}/member-permissions`, { method: 'PATCH', body: { overrides: existing } });
                    setNotice('Member permission override saved');
                    await loadGroup(selected);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Override save failed');
                  }
                }}
              >
                Save override
              </button>
            </div>
          </div>

          <div className="card mt-4 space-y-2">
            <h2 className="text-lg font-bold">Assign group role by username</h2>
            <div className="flex gap-2">
              <input className="input" placeholder="Username (without @)" value={roleUsername} onChange={(e) => setRoleUsername(e.target.value)} />
              <select className="input" value={roleValue} onChange={(e) => setRoleValue(e.target.value)}>
                {ROLES.filter((r) => r !== 'owner').map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <button className="btn-primary" onClick={() => void assignRole()}>Assign</button>
            </div>
          </div>
        </>
      ) : (
        <p className="mt-6 text-slate-400">Select a group to configure its advanced settings.</p>
      )}
    </AdminShell>
  );
}