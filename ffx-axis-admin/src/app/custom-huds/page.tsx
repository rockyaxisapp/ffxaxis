'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { apiRequest, uploadImage } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { CustomHud } from '@/lib/types';

interface HudForm {
  youtuberName: string;
  profileImageUrl: string;
  server: string;
  hudCode: string;
  description: string;
  note: string;
  isPublished: boolean;
}

const EMPTY_FORM: HudForm = {
  youtuberName: '',
  profileImageUrl: '',
  server: '',
  hudCode: '',
  description: '',
  note: '',
  isPublished: true,
};

export default function CustomHudsPage() {
  const [entries, setEntries] = useState<CustomHud[]>([]);
  const [form, setForm] = useState<HudForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [serverFilter, setServerFilter] = useState('All');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ customHuds: CustomHud[] }>('/api/admin/custom-huds');
      setEntries(data.customHuds);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load custom HUD entries.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const servers = useMemo(
    () => [
      'All',
      ...Array.from(
        new Map(entries.map((entry) => [entry.server.trim().toLowerCase(), entry.server.trim()])).values(),
      ).filter(Boolean).sort((a, b) => a.localeCompare(b)),
    ],
    [entries],
  );

  const visibleEntries = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (serverFilter !== 'All' && entry.server.trim().toLowerCase() !== serverFilter.toLowerCase()) return false;
      if (!needle) return true;
      return [entry.youtuberName, entry.server, entry.hudCode, entry.description]
        .some((value) => value.toLowerCase().includes(needle));
    });
  }, [entries, search, serverFilter]);

  const resetForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const startEdit = (entry: CustomHud) => {
    setEditingId(entry.id);
    setForm({
      youtuberName: entry.youtuberName,
      profileImageUrl: entry.profileImageUrl,
      server: entry.server,
      hudCode: entry.hudCode,
      description: entry.description,
      note: entry.note,
      isPublished: entry.isPublished,
    });
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(
        editingId ? `/api/admin/custom-huds/${editingId}` : '/api/admin/custom-huds',
        {
          method: editingId ? 'PATCH' : 'POST',
          body: form,
        },
      );
      setNotice(editingId ? 'Custom HUD updated.' : 'Custom HUD created.');
      resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this HUD.');
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadImage(file);
      setForm((current) => ({ ...current, profileImageUrl: uploaded.url }));
      setNotice('Creator profile image uploaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload the image.');
    } finally {
      setUploading(false);
    }
  };

  const togglePublish = async (entry: CustomHud) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/custom-huds/${entry.id}`, {
        method: 'PATCH',
        body: { isPublished: !entry.isPublished },
      });
      setNotice(entry.isPublished ? 'HUD unpublished.' : 'HUD published.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update publishing status.');
    }
  };

  const remove = async (entry: CustomHud) => {
    if (!window.confirm(`Delete the HUD code from "${entry.youtuberName}"?`)) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/custom-huds/${entry.id}`, { method: 'DELETE' });
      setNotice('HUD entry deleted.');
      if (editingId === entry.id) resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete this HUD.');
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Custom HUD Management"
        subtitle="Manage creator names, profile pictures, server regions and Free Fire HUD codes"
        action={<button className="btn-secondary" onClick={resetForm}>+ Add HUD</button>}
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-5 lg:grid-cols-[400px_1fr]">
        <form onSubmit={save} className="card h-fit space-y-3">
          <h2 className="text-lg font-bold">{editingId ? 'Edit creator HUD' : 'Add creator HUD'}</h2>
          <div>
            <label className="label">YouTuber name</label>
            <input
              className="input"
              value={form.youtuberName}
              onChange={(event) => setForm({ ...form, youtuberName: event.target.value })}
              maxLength={80}
              required
            />
          </div>
          <div>
            <label className="label">Server</label>
            <p className="mb-1 text-xs text-slate-400">
              Add a separate entry for each server. The same YouTuber can have different HUD codes on different servers.
            </p>
            <input
              className="input"
              value={form.server}
              onChange={(event) => setForm({ ...form, server: event.target.value })}
              placeholder="India, Brazil, Global…"
              maxLength={60}
              required
            />
          </div>
          <div>
            <label className="label">Creator profile image URL</label>
            <input
              className="input"
              type="url"
              value={form.profileImageUrl}
              onChange={(event) => setForm({ ...form, profileImageUrl: event.target.value })}
              placeholder="https://…"
              required
            />
            <div className="mt-2 flex items-center gap-2">
              <input
                type="file"
                accept="image/*"
                className="text-xs text-slate-400"
                onChange={(event) => void uploadAvatar(event.target.files?.[0] ?? null)}
              />
              {uploading ? <span className="text-xs text-slate-400">Uploading…</span> : null}
            </div>
            {form.profileImageUrl ? (
              <img
                src={form.profileImageUrl}
                alt="Creator profile preview"
                className="mt-2 h-16 w-16 rounded-full object-cover"
              />
            ) : null}
          </div>
          <div>
            <label className="label">HUD code</label>
            <textarea
              className="input min-h-20"
              value={form.hudCode}
              onChange={(event) => setForm({ ...form, hudCode: event.target.value })}
              maxLength={500}
              required
            />
          </div>
          <div>
            <label className="label">Description (optional)</label>
            <textarea
              className="input min-h-16"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              maxLength={500}
            />
          </div>
          <div>
            <label className="label">Note (optional)</label>
            <textarea
              className="input min-h-16"
              value={form.note}
              onChange={(event) => setForm({ ...form, note: event.target.value })}
              maxLength={500}
              placeholder="Extra details or tips for this server-specific HUD"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.isPublished}
              onChange={(event) => setForm({ ...form, isPublished: event.target.checked })}
            />
            Published (visible in the app)
          </label>
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={saving || uploading}>
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create HUD'}
            </button>
            {editingId ? (
              <button type="button" className="btn-secondary" onClick={resetForm}>Cancel</button>
            ) : null}
          </div>
        </form>

        <section className="space-y-3">
          <div className="card grid gap-3 sm:grid-cols-[1fr_200px]">
            <input
              className="input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search creator, server or code…"
            />
            <select className="input" value={serverFilter} onChange={(event) => setServerFilter(event.target.value)}>
              {servers.map((server) => <option key={server} value={server}>{server === 'All' ? 'All servers' : server}</option>)}
            </select>
          </div>
          {visibleEntries.map((entry) => (
            <article key={entry.id} className="card flex flex-col gap-3 sm:flex-row">
              {entry.profileImageUrl ? (
                <img
                  src={entry.profileImageUrl}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-full object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-raised">🎮</div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold">{entry.youtuberName}</h3>
                  <span className="badge bg-primary/10 text-primaryBright">{entry.server}</span>
                  <span className={`badge ${entry.isPublished ? 'bg-success/10 text-success' : 'bg-slate-600/30 text-slate-400'}`}>
                    {entry.isPublished ? 'Published' : 'Hidden'}
                  </span>
                </div>
                {entry.description ? <p className="mt-1 text-xs text-slate-400">{entry.description}</p> : null}
                {entry.note ? <p className="mt-1 text-xs text-amber-200">Note: {entry.note}</p> : null}
                <p className="mt-2 break-all rounded-lg bg-raised p-2 font-mono text-xs text-slate-200">
                  {entry.hudCode}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button className="btn-secondary btn-sm" onClick={() => startEdit(entry)}>Edit</button>
                  <button className="btn-secondary btn-sm" onClick={() => void togglePublish(entry)}>
                    {entry.isPublished ? 'Unpublish' : 'Publish'}
                  </button>
                  <button className="btn-danger btn-sm" onClick={() => void remove(entry)}>Delete</button>
                </div>
              </div>
            </article>
          ))}
          {visibleEntries.length === 0 ? (
            <div className="card text-sm text-slate-400">
              {entries.length ? 'No HUD entries match these filters.' : 'No creator HUD entries yet.'}
            </div>
          ) : null}
        </section>
      </div>
    </AdminShell>
  );
}
