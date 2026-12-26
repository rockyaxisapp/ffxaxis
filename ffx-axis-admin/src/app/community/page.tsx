'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest, uploadImage } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type {
  AdminAnnouncement,
  AdminCategory,
  CommunityAnalytics,
  CommunitySettings,
} from '@/lib/community-types';

interface FormState {
  id: string | null;
  title: string;
  description: string;
  categoryId: string;
  coverImage: string;
  media: string;
  externalLinks: string;
  actionButtons: string;
  downloadButtons: string;
  productLinks: string;
  status: AdminAnnouncement['status'];
  scheduledAt: string;
  isPinned: boolean;
  isFeatured: boolean;
  commentsEnabled: boolean;
  reactionsEnabled: boolean;
}

const EMPTY: FormState = {
  id: null,
  title: '',
  description: '',
  categoryId: 'official-news',
  coverImage: '',
  media: '',
  externalLinks: '',
  actionButtons: '',
  downloadButtons: '',
  productLinks: '',
  status: 'draft',
  scheduledAt: '',
  isPinned: false,
  isFeatured: false,
  commentsEnabled: true,
  reactionsEnabled: true,
};

function toLines(value: string): { label: string; url: string; style?: string }[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [label, url, style] = line.split('|').map((s) => s.trim());
      return { label: label ?? '', url: url ?? '', style };
    })
    .filter((b) => b.label && b.url);
}

function toMedia(value: string): { type: 'image' | 'video'; url: string; caption: string }[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [type, url, caption] = line.split('|').map((s) => s.trim());
      return {
        type: (type === 'video' ? 'video' : 'image') as 'image' | 'video',
        url: url ?? '',
        caption: caption ?? '',
      };
    })
    .filter((m) => m.url);
}

export default function CommunityPage() {
  const [analytics, setAnalytics] = useState<CommunityAnalytics | null>(null);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [settings, setSettings] = useState<CommunitySettings | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<FormState | null>(null);
  const [categoryForm, setCategoryForm] = useState({ id: '', name: '', color: '#1E90FF', icon: 'megaphone-outline', order: '0' });
  const [reactionRows, setReactionRows] = useState<
    { id: string; title: string; status: string; views: number; comments: number; counts: Record<string, number>; total: number }[]
  >([]);

  const load = useCallback(async () => {
    try {
      const [overview, list, cats, cfg, reactions] = await Promise.all([
        apiRequest<CommunityAnalytics>('/api/admin/community/overview'),
        apiRequest<{ announcements: AdminAnnouncement[] }>('/api/admin/community/announcements'),
        apiRequest<{ categories: AdminCategory[] }>('/api/admin/community/categories'),
        apiRequest<{ settings: CommunitySettings }>('/api/admin/community/settings'),
        apiRequest<{ rows: typeof reactionRows }>('/api/admin/community/reactions'),
      ]);
      setAnalytics(overview);
      setAnnouncements(list.announcements);
      setCategories(cats.categories);
      setSettings(cfg.settings);
      setReactionRows(reactions.rows);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load community');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resetForm = () => {
    setForm({ ...EMPTY, categoryId: categories[0]?.id ?? 'official-news' });
    setPreview(null);
  };

  const startEdit = (a: AdminAnnouncement) => {
    setForm({
      id: a.id,
      title: a.title,
      description: a.description,
      categoryId: a.categoryId,
      coverImage: a.coverImage,
      media: a.media.map((m) => `${m.type} | ${m.url} | ${m.caption}`).join('\n'),
      externalLinks: a.externalLinks.map((l) => `${l.label} | ${l.url}`).join('\n'),
      actionButtons: a.actionButtons.map((b) => `${b.label} | ${b.url} | ${b.style}`).join('\n'),
      downloadButtons: a.downloadButtons.map((b) => `${b.label} | ${b.url} | ${b.style}`).join('\n'),
      productLinks: a.productLinks.map((b) => `${b.label} | ${b.url} | ${b.style}`).join('\n'),
      status: a.status,
      scheduledAt: a.scheduledAt ?? '',
      isPinned: a.isPinned,
      isFeatured: a.isFeatured,
      commentsEnabled: a.commentsEnabled,
      reactionsEnabled: a.reactionsEnabled,
    });
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const payload = (state: FormState) => ({
    title: state.title,
    description: state.description,
    categoryId: state.categoryId,
    coverImage: state.coverImage,
    media: toMedia(state.media),
    externalLinks: toLines(state.externalLinks).map((l) => ({ label: l.label, url: l.url })),
    actionButtons: toLines(state.actionButtons).map((b) => ({ label: b.label, url: b.url, style: b.style || 'primary' })),
    downloadButtons: toLines(state.downloadButtons).map((b) => ({ label: b.label, url: b.url, style: b.style || 'download' })),
    productLinks: toLines(state.productLinks).map((b) => ({ label: b.label, url: b.url, style: b.style || 'product' })),
    status: state.status,
    scheduledAt: state.status === 'scheduled' && state.scheduledAt ? new Date(state.scheduledAt).toISOString() : null,
    isPinned: state.isPinned,
    isFeatured: state.isFeatured,
    commentsEnabled: state.commentsEnabled,
    reactionsEnabled: state.reactionsEnabled,
  });

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (form.id) {
        await apiRequest(`/api/admin/community/announcements/${form.id}`, { method: 'PATCH', body: payload(form) });
        setNotice('Announcement updated');
      } else {
        await apiRequest('/api/admin/community/announcements', { method: 'POST', body: payload(form) });
        setNotice('Announcement created');
      }
      resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const action = async (a: AdminAnnouncement, kind: string, body?: unknown) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/community/announcements/${a.id}/${kind}`, { method: 'POST', body });
      setNotice(`Announcement ${kind}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const remove = async (a: AdminAnnouncement) => {
    if (!window.confirm(`Delete "${a.title}"?`)) return;
    try {
      await apiRequest(`/api/admin/community/announcements/${a.id}`, { method: 'DELETE' });
      setNotice('Announcement deleted');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const upload = async (file: File | null, field: 'coverImage') => {
    if (!file) return;
    setUploading(true);
    try {
      const result = await uploadImage(file);
      setForm((f) => ({ ...f, [field]: result.url }));
      setNotice('Image uploaded to Cloudinary');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const toggleSetting = async (key: keyof CommunitySettings) => {
    if (!settings) return;
    try {
      const updated = await apiRequest<{ settings: CommunitySettings }>('/api/admin/community/settings', {
        method: 'PATCH',
        body: { [key]: !settings[key] },
      });
      setSettings(updated.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Settings update failed');
    }
  };

  const toggleReactionType = async (type: CommunitySettings['allowedReactionTypes'][number]) => {
    if (!settings) return;
    const current = settings.allowedReactionTypes;
    const next = current.includes(type) ? current.filter((t) => t !== type) : [...current, type];
    if (next.length === 0) {
      setError('At least one reaction type must remain enabled');
      return;
    }
    try {
      const updated = await apiRequest<{ settings: CommunitySettings }>('/api/admin/community/settings', {
        method: 'PATCH',
        body: { allowedReactionTypes: next },
      });
      setSettings(updated.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Settings update failed');
    }
  };

  const createCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/community/categories', {
        method: 'POST',
        body: {
          id: categoryForm.id,
          name: categoryForm.name,
          color: categoryForm.color,
          icon: categoryForm.icon,
          order: Number(categoryForm.order) || 0,
        },
      });
      setCategoryForm({ id: '', name: '', color: '#1E90FF', icon: 'megaphone-outline', order: '0' });
      setNotice('Category created');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Category failed');
    }
  };

  const deleteCategory = async (cat: AdminCategory) => {
    if (!window.confirm(`Delete category "${cat.name}"?`)) return;
    try {
      await apiRequest(`/api/admin/community/categories/${cat.id}`, { method: 'DELETE' });
      setNotice('Category deleted');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Community Management"
        subtitle="Notices, announcements, categories, moderation and analytics"
        action={
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => setPreview(form)}>
              Preview
            </button>
            <button className="btn-secondary" onClick={resetForm}>
              + New announcement
            </button>
          </div>
        }
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      {/* Analytics */}
      {analytics ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-7">
            {[
              ['Total', analytics.totalAnnouncements],
              ['Published', analytics.publishedAnnouncements],
              ['Drafts', analytics.draftAnnouncements],
              ['Views', analytics.totalViews],
              ['Comments', analytics.totalComments],
              ['Reactions', analytics.totalReactions],
              ['Reports', analytics.openReports],
            ].map(([label, value]) => (
              <div key={String(label)} className="card p-4">
                <div className="text-[11px] font-semibold uppercase text-slate-400">{label}</div>
                <div className="text-2xl font-extrabold">{value}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="card">
              <h2 className="mb-2 text-sm font-bold">Most viewed</h2>
              {analytics.mostViewed.map((row) => (
                <div key={row.id} className="flex justify-between py-1 text-sm">
                  <span className="truncate pr-2 text-slate-300">{row.title}</span>
                  <span className="font-bold text-primaryBright">{row.views}</span>
                </div>
              ))}
            </div>
            <div className="card">
              <h2 className="mb-2 text-sm font-bold">Most engaged</h2>
              {analytics.mostEngaged.map((row) => (
                <div key={row.id} className="flex justify-between py-1 text-sm">
                  <span className="truncate pr-2 text-slate-300">{row.title}</span>
                  <span className="font-bold text-accent">{row.engagement}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}

      {/* Global settings */}
      {settings ? (
        <div className="mt-4 card">
          <h2 className="mb-3 text-lg font-bold">Community settings</h2>
          <div className="flex flex-wrap gap-4">
            {(
              [
                ['commentsGloballyEnabled', 'Comments globally enabled'],
                ['reactionsGloballyEnabled', 'Reactions globally enabled'],
                ['notificationsEnabled', 'Auto notifications enabled'],
              ] as [keyof CommunitySettings, string][]
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={Boolean(settings[key])} onChange={() => void toggleSetting(key)} />
                {label}
              </label>
            ))}
          </div>
          <div className="mt-3">
            <div className="label">Allowed reaction types</div>
            <div className="flex flex-wrap gap-2">
              {(['like', 'love', 'fire', 'interesting', 'support'] as const).map((type) => {
                const on = settings.allowedReactionTypes.includes(type);
                return (
                  <button
                    key={type}
                    onClick={() => void toggleReactionType(type)}
                    className={`badge border px-3 py-1 ${on ? 'border-primary bg-primary/20 text-primaryBright' : 'border-border text-slate-500'
                      }`}
                  >
                    {type}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Reaction statistics */}
      <div className="mt-4 card overflow-x-auto">
        <h2 className="mb-3 text-lg font-bold">Reaction statistics</h2>
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-400">
            <tr>
              <th className="pb-2">Announcement</th>
              {(['like', 'love', 'fire', 'interesting', 'support'] as const).map((t) => (
                <th key={t} className="pb-2">
                  {t}
                </th>
              ))}
              <th className="pb-2">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {reactionRows.map((row) => (
              <tr key={row.id}>
                <td className="py-2 max-w-xs truncate">{row.title}</td>
                {(['like', 'love', 'fire', 'interesting', 'support'] as const).map((t) => (
                  <td key={t} className="py-2">
                    {row.counts[t] ?? 0}
                  </td>
                ))}
                <td className="py-2 font-bold text-accent">{row.total}</td>
              </tr>
            ))}
            {reactionRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-4 text-slate-400">
                  No reaction data yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[440px_1fr]">
        {/* Editor */}
        <form onSubmit={save} className="card space-y-3">
          <h2 className="text-lg font-bold">{form.id ? 'Edit announcement' : 'Create announcement'}</h2>
          <div>
            <label className="label">Title</label>
            <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          </div>
          <div>
            <label className="label">Description (rich text / plain paragraphs)</label>
            <textarea
              className="input min-h-28"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Category</label>
              <select
                className="input"
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Status</label>
              <select
                className="input"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as FormState['status'] })}
              >
                <option value="draft">Draft</option>
                <option value="scheduled">Scheduled</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>
          {form.status === 'scheduled' ? (
            <div>
              <label className="label">Schedule for</label>
              <input
                className="input"
                type="datetime-local"
                value={form.scheduledAt}
                onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
              />
            </div>
          ) : null}

          <div>
            <label className="label">Cover image</label>
            <input
              className="input"
              value={form.coverImage}
              onChange={(e) => setForm({ ...form, coverImage: e.target.value })}
              placeholder="https://res.cloudinary.com/…"
            />
            <div className="mt-2 flex items-center gap-2">
              <input
                type="file"
                accept="image/*"
                className="text-xs text-slate-400"
                onChange={(e) => void upload(e.target.files?.[0] ?? null, 'coverImage')}
              />
              {uploading ? <span className="text-xs text-slate-400">Uploading…</span> : null}
            </div>
            {form.coverImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.coverImage} alt="Cover" className="mt-2 h-24 rounded-lg object-cover" />
            ) : null}
          </div>

          <div>
            <label className="label">Media (one per line: image|url|caption or video|url|caption)</label>
            <textarea className="input min-h-16" value={form.media} onChange={(e) => setForm({ ...form, media: e.target.value })} />
          </div>
          <div>
            <label className="label">External links (one per line: label|https://url)</label>
            <textarea
              className="input min-h-16"
              value={form.externalLinks}
              onChange={(e) => setForm({ ...form, externalLinks: e.target.value })}
            />
          </div>
          <div>
            <label className="label">Action buttons (label|url|primary)</label>
            <textarea
              className="input min-h-16"
              value={form.actionButtons}
              onChange={(e) => setForm({ ...form, actionButtons: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Download buttons</label>
              <textarea
                className="input min-h-16"
                value={form.downloadButtons}
                onChange={(e) => setForm({ ...form, downloadButtons: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Product links</label>
              <textarea
                className="input min-h-16"
                value={form.productLinks}
                onChange={(e) => setForm({ ...form, productLinks: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-sm">
            {(
              [
                ['isPinned', 'Pinned'],
                ['isFeatured', 'Featured'],
                ['commentsEnabled', 'Comments enabled'],
                ['reactionsEnabled', 'Reactions enabled'],
              ] as [keyof FormState, string][]
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(form[key])}
                  onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button className="btn-primary flex-1" disabled={saving || uploading}>
              {saving ? 'Saving…' : form.id ? 'Save changes' : 'Create'}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setPreview(form)}>
              Preview
            </button>
            {form.id ? (
              <button type="button" className="btn-secondary" onClick={resetForm}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>

        {/* List + categories */}
        <div className="space-y-5">
          <div className="card overflow-x-auto">
            <h2 className="mb-3 text-lg font-bold">Announcements ({announcements.length})</h2>
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-400">
                <tr>
                  <th className="pb-2">Title</th>
                  <th className="pb-2">Category</th>
                  <th className="pb-2">Status</th>
                  <th className="pb-2">Engagement</th>
                  <th className="pb-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {announcements.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2">
                      <div className="font-semibold">{a.title}</div>
                      <div className="text-xs text-slate-500">
                        {a.authorName} · {a.isPinned ? 'Pinned · ' : ''}
                        {a.isFeatured ? 'Featured · ' : ''}
                        {a.publishedAt ? new Date(a.publishedAt).toLocaleDateString() : 'not published'}
                      </div>
                    </td>
                    <td className="py-2 text-xs text-slate-400">{a.categoryName}</td>
                    <td className="py-2">
                      <span
                        className={`badge ${a.status === 'published'
                            ? 'bg-success/10 text-success'
                            : a.status === 'scheduled'
                              ? 'bg-warning/10 text-warning'
                              : 'bg-slate-600/30 text-slate-400'
                          }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-2 text-xs text-slate-400">
                      👁 {a.views} · 💬 {a.commentCount} · ♥{' '}
                      {Object.values(a.reactionCounts).reduce((s, n) => s + n, 0)}
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button className="btn-secondary btn-sm" onClick={() => startEdit(a)}>
                          Edit
                        </button>
                        {a.status === 'published' ? (
                          <button className="btn-secondary btn-sm" onClick={() => void action(a, 'unpublish')}>
                            Unpublish
                          </button>
                        ) : (
                          <button className="btn-secondary btn-sm" onClick={() => void action(a, 'publish')}>
                            Publish
                          </button>
                        )}
                        <button className="btn-secondary btn-sm" onClick={() => void action(a, 'pin', { pinned: !a.isPinned })}>
                          {a.isPinned ? 'Unpin' : 'Pin'}
                        </button>
                        <button
                          className="btn-secondary btn-sm"
                          onClick={() => void action(a, 'feature', { featured: !a.isFeatured })}
                        >
                          {a.isFeatured ? 'Unfeature' : 'Feature'}
                        </button>
                        <button className="btn-danger btn-sm" onClick={() => void remove(a)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {announcements.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-4 text-slate-400">
                      No announcements yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="card">
            <h2 className="mb-3 text-lg font-bold">Categories</h2>
            <div className="mb-3 flex flex-wrap gap-2">
              {categories.map((c) => (
                <span key={c.id} className="badge gap-2 border border-border px-3 py-1 text-slate-300">
                  <span style={{ color: c.color }}>●</span> {c.name} ({c.id})
                  <button className="text-danger" onClick={() => void deleteCategory(c)}>
                    ✕
                  </button>
                </span>
              ))}
            </div>
            <form onSubmit={createCategory} className="flex flex-wrap items-end gap-2">
              <div>
                <label className="label">ID</label>
                <input
                  className="input w-36"
                  value={categoryForm.id}
                  onChange={(e) => setCategoryForm({ ...categoryForm, id: e.target.value.toLowerCase() })}
                  placeholder="events"
                  required
                />
              </div>
              <div>
                <label className="label">Name</label>
                <input
                  className="input w-44"
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                  placeholder="Events"
                  required
                />
              </div>
              <div>
                <label className="label">Colour</label>
                <input
                  className="input w-28"
                  value={categoryForm.color}
                  onChange={(e) => setCategoryForm({ ...categoryForm, color: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Order</label>
                <input
                  className="input w-20"
                  type="number"
                  value={categoryForm.order}
                  onChange={(e) => setCategoryForm({ ...categoryForm, order: e.target.value })}
                />
              </div>
              <button className="btn-primary">Add category</button>
            </form>
          </div>
        </div>
      </div>

      {/* Preview modal */}
      {preview ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="card max-h-[85vh] w-full max-w-lg overflow-y-auto">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-lg font-bold">Preview</h2>
              <button className="btn-secondary btn-sm" onClick={() => setPreview(null)}>
                Close
              </button>
            </div>
            <div className="text-xs text-slate-400">
              {categories.find((c) => c.id === preview.categoryId)?.name ?? preview.categoryId}
              {preview.isPinned ? ' · PINNED' : ''}
              {preview.isFeatured ? ' · FEATURED' : ''}
            </div>
            <h3 className="mt-1 text-xl font-extrabold">{preview.title || '(untitled)'}</h3>
            {preview.coverImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview.coverImage} alt="" className="mt-3 h-40 w-full rounded-lg object-cover" />
            ) : null}
            <p className="mt-3 whitespace-pre-line text-sm text-slate-300">{preview.description}</p>
            <div className="mt-3 text-xs text-slate-500">
              Comments: {preview.commentsEnabled ? 'on' : 'off'} · Reactions: {preview.reactionsEnabled ? 'on' : 'off'}
            </div>
          </div>
        </div>
      ) : null}
    </AdminShell>
  );
}
