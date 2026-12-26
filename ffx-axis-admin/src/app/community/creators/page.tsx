'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { AdminCreator } from '@/lib/community-types';

interface CreatorForm {
  id: string | null;
  uid: string;
  email: string;
  displayName: string;
  username: string;
  bio: string;
  avatarUrl: string;
  tiktok: string;
  youtube: string;
  instagram: string;
  other: string;
  isVerified: boolean;
  canPublish: boolean;
  featured: boolean;
  status: AdminCreator['status'];
}

const EMPTY: CreatorForm = {
  id: null,
  uid: '',
  email: '',
  displayName: '',
  username: '',
  bio: '',
  avatarUrl: '',
  tiktok: '',
  youtube: '',
  instagram: '',
  other: '',
  isVerified: false,
  canPublish: false,
  featured: false,
  status: 'pending',
};

const STATUS_STYLE: Record<string, string> = {
  approved: 'bg-success/10 text-success',
  pending: 'bg-warning/10 text-warning',
  rejected: 'bg-danger/10 text-danger',
  revoked: 'bg-slate-600/30 text-slate-400',
};

export default function CreatorsPage() {
  const [creators, setCreators] = useState<AdminCreator[]>([]);
  const [form, setForm] = useState<CreatorForm>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ creators: AdminCreator[] }>('/api/admin/community/creators');
      setCreators(data.creators);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load creators');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const reset = () => setForm(EMPTY);

  const startEdit = (creator: AdminCreator) => {
    setForm({
      id: creator.id,
      uid: creator.uid,
      email: creator.email,
      displayName: creator.displayName,
      username: creator.username,
      bio: creator.bio,
      avatarUrl: creator.avatarUrl,
      tiktok: creator.socials.tiktok,
      youtube: creator.socials.youtube,
      instagram: creator.socials.instagram,
      other: creator.socials.other,
      isVerified: creator.isVerified,
      canPublish: creator.canPublish,
      featured: creator.featured,
      status: creator.status,
    });
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const body = {
        uid: form.uid || undefined,
        email: form.email || undefined,
        displayName: form.displayName,
        username: form.username,
        bio: form.bio,
        avatarUrl: form.avatarUrl,
        socials: { tiktok: form.tiktok, youtube: form.youtube, instagram: form.instagram, other: form.other },
        isVerified: form.isVerified,
        canPublish: form.canPublish,
        featured: form.featured,
        status: form.status,
      };
      if (form.id) {
        await apiRequest(`/api/admin/community/creators/${form.id}`, { method: 'PATCH', body });
        setNotice('Creator updated');
      } else {
        await apiRequest('/api/admin/community/creators', { method: 'POST', body });
        setNotice('Creator added');
      }
      reset();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const action = async (creator: AdminCreator, path: string, body?: unknown, label = '') => {
    setError(null);
    try {
      await apiRequest(`/api/admin/community/creators/${creator.id}/${path}`, { method: 'POST', body });
      if (label) setNotice(label);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const remove = async (creator: AdminCreator) => {
    if (!window.confirm(`Delete creator "${creator.displayName}"?`)) return;
    try {
      await apiRequest(`/api/admin/community/creators/${creator.id}`, { method: 'DELETE' });
      setNotice('Creator deleted');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Creator Management"
        subtitle="Approve creators, verify profiles and control publishing permissions"
        action={
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={reset}>
              + New creator
            </button>
          </div>
        }
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-5 lg:grid-cols-[400px_1fr]">
        <form onSubmit={save} className="card space-y-3">
          <h2 className="text-lg font-bold">{form.id ? 'Edit creator' : 'Add creator'}</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Display name</label>
              <input className="input" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required />
            </div>
            <div>
              <label className="label">Username</label>
              <input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })} required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Linked user UID</label>
              <input className="input" value={form.uid} onChange={(e) => setForm({ ...form, uid: e.target.value })} />
            </div>
            <div>
              <label className="label">Email</label>
              <input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Bio</label>
            <textarea className="input min-h-16" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </div>
          <div>
            <label className="label">Avatar URL</label>
            <input className="input" value={form.avatarUrl} onChange={(e) => setForm({ ...form, avatarUrl: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">TikTok</label>
              <input className="input" value={form.tiktok} onChange={(e) => setForm({ ...form, tiktok: e.target.value })} />
            </div>
            <div>
              <label className="label">YouTube</label>
              <input className="input" value={form.youtube} onChange={(e) => setForm({ ...form, youtube: e.target.value })} />
            </div>
            <div>
              <label className="label">Instagram</label>
              <input className="input" value={form.instagram} onChange={(e) => setForm({ ...form, instagram: e.target.value })} />
            </div>
            <div>
              <label className="label">Other</label>
              <input className="input" value={form.other} onChange={(e) => setForm({ ...form, other: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Status</label>
            <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as AdminCreator['status'] })}>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="revoked">Revoked</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.isVerified} onChange={(e) => setForm({ ...form, isVerified: e.target.checked })} />
              Verified
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.canPublish} onChange={(e) => setForm({ ...form, canPublish: e.target.checked })} />
              Can publish
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} />
              Featured
            </label>
          </div>
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={saving}>
              {saving ? 'Saving…' : form.id ? 'Save changes' : 'Add creator'}
            </button>
            {form.id ? (
              <button type="button" className="btn-secondary" onClick={reset}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>

        <div className="space-y-3">
          {creators.map((creator) => (
            <div key={creator.id} className="card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{creator.displayName}</span>
                    {creator.isVerified ? <span className="text-primaryBright">✔</span> : null}
                    <span className={`badge ${STATUS_STYLE[creator.status] ?? ''}`}>{creator.status}</span>
                    {creator.canPublish ? <span className="badge bg-primary/10 text-primaryBright">Can publish</span> : null}
                  </div>
                  <div className="text-xs text-slate-400">
                    @{creator.username} · {creator.email || 'no email'}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button className="btn-secondary btn-sm" onClick={() => startEdit(creator)}>
                    Edit
                  </button>
                  {creator.status !== 'approved' ? (
                    <button className="btn-secondary btn-sm" onClick={() => void action(creator, 'approve', undefined, 'Creator approved')}>
                      Approve
                    </button>
                  ) : (
                    <button className="btn-secondary btn-sm" onClick={() => void action(creator, 'revoke', undefined, 'Creator revoked')}>
                      Revoke
                    </button>
                  )}
                  {creator.status === 'pending' ? (
                    <button className="btn-secondary btn-sm" onClick={() => void action(creator, 'reject', undefined, 'Creator rejected')}>
                      Reject
                    </button>
                  ) : null}
                  <button className="btn-secondary btn-sm" onClick={() => void action(creator, 'verify', { verified: !creator.isVerified }, creator.isVerified ? 'Verification removed' : 'Creator verified')}>
                    {creator.isVerified ? 'Unverify' : 'Verify'}
                  </button>
                  <button className="btn-secondary btn-sm" onClick={() => void action(creator, 'publishing', { canPublish: !creator.canPublish }, creator.canPublish ? 'Publishing disabled' : 'Publishing enabled')}>
                    {creator.canPublish ? 'Disable publishing' : 'Enable publishing'}
                  </button>
                  <button className="btn-danger btn-sm" onClick={() => void remove(creator)}>
                    Delete
                  </button>
                </div>
              </div>
              {creator.bio ? <p className="mt-2 text-sm text-slate-300">{creator.bio}</p> : null}
              <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-400">
                {creator.socials.tiktok ? <span>TikTok: {creator.socials.tiktok}</span> : null}
                {creator.socials.youtube ? <span>YouTube: {creator.socials.youtube}</span> : null}
                {creator.socials.instagram ? <span>Instagram: {creator.socials.instagram}</span> : null}
                {creator.socials.other ? <span>Other: {creator.socials.other}</span> : null}
              </div>
            </div>
          ))}
          {creators.length === 0 ? <div className="text-slate-400">No creators yet.</div> : null}
        </div>
      </div>
    </AdminShell>
  );
}
