'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { AdminNotification, NotificationTemplate } from '@/lib/community-types';

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [templates, setTemplates] = useState<NotificationTemplate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [form, setForm] = useState({
    title: '',
    body: '',
    announcementId: '',
    target: 'all' as 'all' | 'creators' | 'admins',
    scheduledAt: '',
  });
  const [templateForm, setTemplateForm] = useState({ key: '', name: '', title: '', body: '' });

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ notifications: AdminNotification[]; templates: NotificationTemplate[] }>(
        '/api/admin/community/notifications',
      );
      setNotifications(data.notifications);
      setTemplates(data.templates);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<{
        successCount: number;
        failureCount: number;
        tokenCount: number;
      }>('/api/admin/community/notifications/send', {
        method: 'POST',
        body: {
          title: form.title,
          body: form.body,
          announcementId: form.announcementId || null,
          target: form.target,
          scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
        },
      });
      setNotice(
        `Notification saved — ${result.tokenCount} device token(s), ${result.successCount} delivered, ${result.failureCount} failed.`,
      );
      setForm({ title: '', body: '', announcementId: '', target: 'all', scheduledAt: '' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Send failed');
    } finally {
      setSending(false);
    }
  };

  const remove = async (n: AdminNotification) => {
    if (!window.confirm('Delete this notification record?')) return;
    try {
      await apiRequest(`/api/admin/community/notifications/${n.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const saveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/community/notification-templates', { method: 'POST', body: templateForm });
      setTemplateForm({ key: '', name: '', title: '', body: '' });
      setNotice('Template saved');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Template save failed');
    }
  };

  const useTemplate = (t: NotificationTemplate) => {
    setForm((f) => ({ ...f, title: t.title, body: t.body }));
  };

  const removeTemplate = async (t: NotificationTemplate) => {
    try {
      await apiRequest(`/api/admin/community/notification-templates/${t.key}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Notification Management"
        subtitle="Send push notifications, link announcements, target audiences and manage templates"
        action={
          <button className="btn-secondary" onClick={() => void load()}>
            Refresh
          </button>
        }
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-5 xl:grid-cols-[420px_1fr]">
        <div className="space-y-5">
          <form onSubmit={send} className="card space-y-3">
            <h2 className="text-lg font-bold">Send notification</h2>
            <div>
              <label className="label">Title</label>
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
            </div>
            <div>
              <label className="label">Body</label>
              <textarea className="input min-h-16" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required />
            </div>
            <div>
              <label className="label">Link to announcement ID (optional)</label>
              <input
                className="input"
                value={form.announcementId}
                onChange={(e) => setForm({ ...form, announcementId: e.target.value })}
                placeholder="announcement document id"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Target audience</label>
                <select
                  className="input"
                  value={form.target}
                  onChange={(e) => setForm({ ...form, target: e.target.value as typeof form.target })}
                >
                  <option value="all">All users</option>
                  <option value="creators">Creators</option>
                  <option value="admins">Admins</option>
                </select>
              </div>
              <div>
                <label className="label">Schedule (optional)</label>
                <input
                  className="input"
                  type="datetime-local"
                  value={form.scheduledAt}
                  onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
                />
              </div>
            </div>
            <button className="btn-primary w-full" disabled={sending}>
              {sending ? 'Sending…' : form.scheduledAt ? 'Schedule notification' : 'Send notification'}
            </button>
          </form>

          <form onSubmit={saveTemplate} className="card space-y-3">
            <h2 className="text-lg font-bold">Notification templates</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Key</label>
                <input
                  className="input"
                  value={templateForm.key}
                  onChange={(e) => setTemplateForm({ ...templateForm, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })}
                  placeholder="new_announcement"
                  required
                />
              </div>
              <div>
                <label className="label">Name</label>
                <input className="input" value={templateForm.name} onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })} required />
              </div>
            </div>
            <div>
              <label className="label">Title</label>
              <input className="input" value={templateForm.title} onChange={(e) => setTemplateForm({ ...templateForm, title: e.target.value })} required />
            </div>
            <div>
              <label className="label">Body</label>
              <textarea className="input min-h-14" value={templateForm.body} onChange={(e) => setTemplateForm({ ...templateForm, body: e.target.value })} required />
            </div>
            <button className="btn-secondary w-full">Save template</button>
            <div className="space-y-2">
              {templates.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-200">{t.name}</div>
                    <div className="truncate text-slate-500">{t.title}</div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button type="button" className="btn-secondary btn-sm" onClick={() => useTemplate(t)}>
                      Use
                    </button>
                    <button type="button" className="btn-danger btn-sm" onClick={() => void removeTemplate(t)}>
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </form>
        </div>

        <div className="card overflow-x-auto">
          <h2 className="mb-3 text-lg font-bold">Sent &amp; scheduled ({notifications.length})</h2>
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-400">
              <tr>
                <th className="pb-2">Notification</th>
                <th className="pb-2">Target</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Delivery</th>
                <th className="pb-2">When</th>
                <th className="pb-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {notifications.map((n) => (
                <tr key={n.id}>
                  <td className="py-2">
                    <div className="font-semibold">{n.title}</div>
                    <div className="line-clamp-1 text-xs text-slate-500">{n.body}</div>
                  </td>
                  <td className="py-2 text-xs text-slate-400">{n.target}</td>
                  <td className="py-2">
                    <span
                      className={`badge ${n.status === 'sent'
                          ? 'bg-success/10 text-success'
                          : n.status === 'scheduled'
                            ? 'bg-warning/10 text-warning'
                            : 'bg-danger/10 text-danger'
                        }`}
                    >
                      {n.status}
                    </span>
                  </td>
                  <td className="py-2 text-xs text-slate-400">
                    {n.successCount}/{n.tokenCount} ok · {n.failureCount} failed
                  </td>
                  <td className="py-2 text-xs text-slate-500">
                    {n.sentAt
                      ? new Date(n.sentAt).toLocaleString()
                      : n.scheduledAt
                        ? `for ${new Date(n.scheduledAt).toLocaleString()}`
                        : ''}
                  </td>
                  <td className="py-2">
                    <button className="btn-danger btn-sm" onClick={() => void remove(n)}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
              {notifications.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-slate-400">
                    No notifications yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
