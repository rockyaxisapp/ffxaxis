'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest, uploadImage } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';

interface AdminGroup {
  conversationId: string;
  name: string;
  description: string;
  picture: string;
  ownerId: string;
  adminIds: string[];
  visibility: 'public' | 'private';
  isOfficial: boolean;
  isGloballyPinned: boolean;
  pinPriority: number;
  pinExpiresAt: string | null;
  isFeatured: boolean;
  archived: boolean;
  autoJoinNewUsers: boolean;
  joinPolicy: 'invite_only' | 'open' | 'auto';
  whoCanSendMessages: 'everyone' | 'admins' | 'selected';
  whoCanEditInfo: 'everyone' | 'admins';
  whoCanAddMembers: 'everyone' | 'admins';
  whoCanManageMembership: 'owner' | 'admins';
  memberCount: number;
}

interface GroupForm {
  name: string;
  description: string;
  pictureUrl: string;
  visibility: 'public' | 'private';
  isOfficial: boolean;
  isGloballyPinned: boolean;
  pinPriority: string;
  pinExpiresAt: string;
  isFeatured: boolean;
  autoJoinNewUsers: boolean;
  joinPolicy: 'invite_only' | 'open' | 'auto';
  whoCanSendMessages: 'everyone' | 'admins' | 'selected';
  whoCanEditInfo: 'everyone' | 'admins';
  whoCanAddMembers: 'everyone' | 'admins';
  whoCanManageMembership: 'owner' | 'admins';
}

const EMPTY: GroupForm = {
  name: '',
  description: '',
  pictureUrl: '',
  visibility: 'public',
  isOfficial: true,
  isGloballyPinned: false,
  pinPriority: '0',
  pinExpiresAt: '',
  isFeatured: false,
  autoJoinNewUsers: false,
  joinPolicy: 'invite_only',
  whoCanSendMessages: 'everyone',
  whoCanEditInfo: 'admins',
  whoCanAddMembers: 'admins',
  whoCanManageMembership: 'admins',
};

export default function GroupsAdminPage() {
  const [groups, setGroups] = useState<AdminGroup[]>([]);
  const [form, setForm] = useState<GroupForm>(EMPTY);
  const [createForm, setCreateForm] = useState<GroupForm>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [memberGroupId, setMemberGroupId] = useState('');
  const [memberIds, setMemberIds] = useState('');
  const [broadcastGroupIds, setBroadcastGroupIds] = useState('');
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastAll, setBroadcastAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ groups: AdminGroup[] }>('/api/admin/chats/groups');
      setGroups(data.groups);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load groups');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const formFromGroup = (group: AdminGroup): GroupForm => ({
    name: group.name,
    description: group.description,
    pictureUrl: group.picture,
    visibility: group.visibility,
    isOfficial: group.isOfficial,
    isGloballyPinned: group.isGloballyPinned,
    pinPriority: String(group.pinPriority),
    pinExpiresAt: group.pinExpiresAt ? group.pinExpiresAt.slice(0, 16) : '',
    isFeatured: group.isFeatured,
    autoJoinNewUsers: group.autoJoinNewUsers,
    joinPolicy: group.joinPolicy,
    whoCanSendMessages: group.whoCanSendMessages,
    whoCanEditInfo: group.whoCanEditInfo,
    whoCanAddMembers: group.whoCanAddMembers,
    whoCanManageMembership: group.whoCanManageMembership,
  });

  const startEdit = (group: AdminGroup) => {
    setEditing(group.conversationId);
    setForm(formFromGroup(group));
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const payload = (state: GroupForm) => ({
    name: state.name,
    description: state.description,
    pictureUrl: state.pictureUrl,
    visibility: state.visibility,
    isOfficial: state.isOfficial,
    isGloballyPinned: state.isGloballyPinned,
    pinPriority: Number(state.pinPriority) || 0,
    pinExpiresAt: state.pinExpiresAt ? new Date(state.pinExpiresAt).toISOString() : null,
    isFeatured: state.isFeatured,
    autoJoinNewUsers: state.autoJoinNewUsers,
    joinPolicy: state.joinPolicy,
    whoCanSendMessages: state.whoCanSendMessages,
    whoCanEditInfo: state.whoCanEditInfo,
    whoCanAddMembers: state.whoCanAddMembers,
    whoCanManageMembership: state.whoCanManageMembership,
  });

  const createGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/chats/groups', {
        method: 'POST',
        body: { ...payload(createForm), adminIds: [], memberIds: [] },
      });
      setNotice('Official group created');
      setCreateForm(EMPTY);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/chats/groups/${editing}`, { method: 'PATCH', body: payload(form) });
      setNotice('Group updated');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const patchGroup = async (conversationId: string, patch: Record<string, unknown>) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/chats/groups/${conversationId}`, { method: 'PATCH', body: patch });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const uploadPicture = async (file: File | null, target: 'create' | 'edit') => {
    if (!file) return;
    setUploading(true);
    try {
      const result = await uploadImage(file);
      if (target === 'create') setCreateForm((f) => ({ ...f, pictureUrl: result.url }));
      else setForm((f) => ({ ...f, pictureUrl: result.url }));
      setNotice('Picture uploaded to Cloudinary');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const addMembers = async () => {
    if (!memberGroupId) return;
    const ids = memberIds.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    if (ids.length === 0) return;
    try {
      const result = await apiRequest<{ added: number }>(`/api/admin/chats/groups/${memberGroupId}/members`, {
        method: 'POST',
        body: { userIds: ids, role: 'member' },
      });
      setNotice(`Added ${result.added} members`);
      setMemberIds('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Add members failed');
    }
  };

  const addAllUsers = async () => {
    if (!memberGroupId) return;
    if (!window.confirm('Add every eligible existing user to this group?')) return;
    try {
      const result = await apiRequest<{ added: number; totalUsers: number }>(
        `/api/admin/chats/groups/${memberGroupId}/members/all-users`,
        { method: 'POST' },
      );
      setNotice(`Added ${result.added} of ${result.totalUsers} users`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Add all users failed');
    }
  };

  const broadcast = async () => {
    const ids = broadcastGroupIds.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    if (!broadcastAll && ids.length === 0) {
      setError('Choose groups or all official groups');
      return;
    }
    try {
      const result = await apiRequest<{ sent: number; skipped: number }>('/api/admin/chats/groups/broadcast', {
        method: 'POST',
        body: { groupIds: ids, allOfficialGroups: broadcastAll, text: broadcastText, pinned: false },
      });
      setNotice(`Broadcast sent to ${result.sent} groups (${result.skipped} skipped)`);
      setBroadcastText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Broadcast failed');
    }
  };

  const toggleField = (
    key: 'isOfficial' | 'isGloballyPinned' | 'isFeatured' | 'autoJoinNewUsers' | 'visibility',
  ) => {
    if (!editing) return;
    const current = form[key];
    const next = key === 'visibility' ? (current === 'public' ? 'private' : 'public') : !current;
    setForm({ ...form, [key]: next });
    void patchGroup(editing, { [key]: next });
  };

  const GroupFields = ({
    state,
    setState,
    onUpload,
  }: {
    state: GroupForm;
    setState: (next: GroupForm) => void;
    onUpload: (file: File | null) => void;
  }) => (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Name</label>
          <input className="input" value={state.name} onChange={(e) => setState({ ...state, name: e.target.value })} required />
        </div>
        <div>
          <label className="label">Visibility</label>
          <select className="input" value={state.visibility} onChange={(e) => setState({ ...state, visibility: e.target.value as 'public' | 'private' })}>
            <option value="public">Public</option>
            <option value="private">Private</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label">Description</label>
        <textarea className="input min-h-16" value={state.description} onChange={(e) => setState({ ...state, description: e.target.value })} />
      </div>
      <div>
        <label className="label">Picture URL</label>
        <input className="input" value={state.pictureUrl} onChange={(e) => setState({ ...state, pictureUrl: e.target.value })} />
        <div className="mt-1 flex items-center gap-2">
          <input type="file" accept="image/*" className="text-xs text-slate-400" onChange={(e) => onUpload(e.target.files?.[0] ?? null)} />
          {uploading ? <span className="text-xs text-slate-400">Uploading…</span> : null}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Join policy</label>
          <select className="input" value={state.joinPolicy} onChange={(e) => setState({ ...state, joinPolicy: e.target.value as GroupForm['joinPolicy'] })}>
            <option value="invite_only">Invite only</option>
            <option value="open">Open</option>
            <option value="auto">Auto</option>
          </select>
        </div>
        <div>
          <label className="label">Pin priority</label>
          <input className="input" type="number" value={state.pinPriority} onChange={(e) => setState({ ...state, pinPriority: e.target.value })} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Pin expires at</label>
          <input className="input" type="datetime-local" value={state.pinExpiresAt} onChange={(e) => setState({ ...state, pinExpiresAt: e.target.value })} />
        </div>
        <div>
          <label className="label">Who can send messages</label>
          <select className="input" value={state.whoCanSendMessages} onChange={(e) => setState({ ...state, whoCanSendMessages: e.target.value as GroupForm['whoCanSendMessages'] })}>
            <option value="everyone">Everyone</option>
            <option value="admins">Admins only</option>
            <option value="selected">Selected roles</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="label">Who can edit info</label>
          <select className="input" value={state.whoCanEditInfo} onChange={(e) => setState({ ...state, whoCanEditInfo: e.target.value as 'everyone' | 'admins' })}>
            <option value="admins">Admins</option>
            <option value="everyone">Everyone</option>
          </select>
        </div>
        <div>
          <label className="label">Who can add members</label>
          <select className="input" value={state.whoCanAddMembers} onChange={(e) => setState({ ...state, whoCanAddMembers: e.target.value as 'everyone' | 'admins' })}>
            <option value="admins">Admins</option>
            <option value="everyone">Everyone</option>
          </select>
        </div>
        <div>
          <label className="label">Who manages members</label>
          <select className="input" value={state.whoCanManageMembership} onChange={(e) => setState({ ...state, whoCanManageMembership: e.target.value as 'owner' | 'admins' })}>
            <option value="admins">Admins</option>
            <option value="owner">Owner only</option>
          </select>
        </div>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={state.isOfficial} onChange={(e) => setState({ ...state, isOfficial: e.target.checked })} />Official</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={state.isGloballyPinned} onChange={(e) => setState({ ...state, isGloballyPinned: e.target.checked })} />Globally pinned</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={state.isFeatured} onChange={(e) => setState({ ...state, isFeatured: e.target.checked })} />Featured</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={state.autoJoinNewUsers} onChange={(e) => setState({ ...state, autoJoinNewUsers: e.target.checked })} />Auto-join new users</label>
      </div>
    </div>
  );

  return (
    <AdminShell>
      <PageHeader title="Group Management" subtitle="Official groups, global pins, membership and permissions" action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>} />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-5 lg:grid-cols-[420px_1fr]">
        <div className="space-y-5">
          <form onSubmit={createGroup} className="card space-y-3">
            <h2 className="text-lg font-bold">Create official group</h2>
            <GroupFields state={createForm} setState={setCreateForm} onUpload={(f) => void uploadPicture(f, 'create')} />
            <button className="btn-primary w-full" disabled={saving || uploading}>
              {saving ? 'Creating…' : 'Create group'}
            </button>
          </form>

          <div className="card space-y-3">
            <h2 className="text-lg font-bold">Membership</h2>
            <div>
              <label className="label">Group</label>
              <select className="input" value={memberGroupId} onChange={(e) => setMemberGroupId(e.target.value)}>
                <option value="">Select a group</option>
                {groups.map((g) => (
                  <option key={g.conversationId} value={g.conversationId}>
                    {g.name} ({g.memberCount})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">User UIDs (comma or space separated)</label>
              <textarea className="input min-h-16" value={memberIds} onChange={(e) => setMemberIds(e.target.value)} />
            </div>
            <div className="flex gap-2">
              <button className="btn-primary btn-sm" onClick={() => void addMembers()}>Add selected users</button>
              <button className="btn-secondary btn-sm" onClick={() => void addAllUsers()}>Add all eligible users</button>
            </div>
          </div>

          <div className="card space-y-3">
            <h2 className="text-lg font-bold">Official group announcement</h2>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={broadcastAll} onChange={(e) => setBroadcastAll(e.target.checked)} />
              All official groups
            </label>
            {!broadcastAll ? (
              <div>
                <label className="label">Group IDs (comma separated)</label>
                <input className="input" value={broadcastGroupIds} onChange={(e) => setBroadcastGroupIds(e.target.value)} />
              </div>
            ) : null}
            <div>
              <label className="label">Message</label>
              <textarea className="input min-h-16" value={broadcastText} onChange={(e) => setBroadcastText(e.target.value)} />
            </div>
            <button className="btn-primary w-full" onClick={() => void broadcast()}>Send announcement</button>
          </div>
        </div>

        <div className="space-y-5">
          {editing ? (
            <form onSubmit={saveEdit} className="card space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Edit group</h2>
                <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing(null)}>Close</button>
              </div>
              <GroupFields state={form} setState={setForm} onUpload={(f) => void uploadPicture(f, 'edit')} />
              <button className="btn-primary w-full" disabled={saving || uploading}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </form>
          ) : null}

          {groups.map((group) => (
            <div key={group.conversationId} className="card">
              <div className="flex flex-wrap items-center gap-2">
                <div className="font-bold">{group.name}</div>
                {group.isOfficial ? <span className="badge bg-primary/10 text-primaryBright">Official</span> : null}
                {group.isGloballyPinned ? <span className="badge bg-warning/10 text-warning">Globally pinned</span> : null}
                {group.isFeatured ? <span className="badge bg-success/10 text-success">Featured</span> : null}
                {group.archived ? <span className="badge bg-danger/10 text-danger">Archived</span> : null}
                <span className="ml-auto text-xs text-slate-400">{group.memberCount} members</span>
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {group.visibility} · send: {group.whoCanSendMessages} · pin priority {group.pinPriority} · join: {group.joinPolicy}
                {group.pinExpiresAt ? ` · pin expires ${new Date(group.pinExpiresAt).toLocaleString()}` : ''}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button className="btn-secondary btn-sm" onClick={() => startEdit(group)}>Edit</button>
                <button className="btn-secondary btn-sm" onClick={() => void patchGroup(group.conversationId, { isGloballyPinned: !group.isGloballyPinned })}>
                  {group.isGloballyPinned ? 'Unpin globally' : 'Pin globally'}
                </button>
                <button className="btn-secondary btn-sm" onClick={() => void patchGroup(group.conversationId, { isFeatured: !group.isFeatured })}>
                  {group.isFeatured ? 'Unfeature' : 'Feature'}
                </button>
                <button className="btn-secondary btn-sm" onClick={() => void patchGroup(group.conversationId, { autoJoinNewUsers: !group.autoJoinNewUsers })}>
                  {group.autoJoinNewUsers ? 'Disable auto-join' : 'Enable auto-join'}
                </button>
                <button className="btn-secondary btn-sm" onClick={() => void patchGroup(group.conversationId, { archived: !group.archived })}>
                  {group.archived ? 'Restore' : 'Archive'}
                </button>
              </div>
            </div>
          ))}
          {groups.length === 0 ? <div className="text-slate-400">No groups yet.</div> : null}
        </div>
      </div>
    </AdminShell>
  );
}
