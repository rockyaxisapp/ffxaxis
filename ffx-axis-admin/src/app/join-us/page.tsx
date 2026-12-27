'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { JoinUsSocialLink } from '@/lib/community-types';

const MAX_SOCIAL_LINKS = 20;

export default function JoinUsLinksPage() {
  const [links, setLinks] = useState<JoinUsSocialLink[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ links: JoinUsSocialLink[] }>('/api/admin/community/join-us-links');
      setLinks(data.links);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load social links');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!links) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const data = await apiRequest<{ links: JoinUsSocialLink[] }>('/api/admin/community/join-us-links', {
        method: 'PATCH',
        body: links,
      });
      setLinks(data.links);
      setNotice('Join Us social links saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save social links');
    } finally {
      setSaving(false);
    }
  };

  const updateLink = (id: string, patch: Partial<JoinUsSocialLink>) => {
    setLinks((current) => current?.map((link) => link.id === id ? { ...link, ...patch } : link) ?? null);
  };

  const addLink = () => {
    setLinks((current) => {
      if (!current || current.length >= MAX_SOCIAL_LINKS) return current;
      return [...current, { id: globalThis.crypto.randomUUID(), label: '', handle: '', url: '' }];
    });
  };

  const removeLink = (id: string) => {
    setLinks((current) => current?.filter((link) => link.id !== id) ?? null);
  };

  const moveLink = (index: number, offset: -1 | 1) => {
    setLinks((current) => {
      if (!current) return current;
      const destination = index + offset;
      if (destination < 0 || destination >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
      return reordered;
    });
  };

  return (
    <AdminShell>
      <PageHeader
        title="Join Us social links"
        subtitle="Add, edit, remove, and reorder channels shown on the app’s Join Us page."
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}
      {loading ? (
        <div className="card text-sm text-slate-400">Loading social links…</div>
      ) : links ? (
        <form onSubmit={save} className="card space-y-4">
          <p className="text-sm text-slate-400">
            Add any social platform or community channel. Use a valid http(s) URL; the handle is optional.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-400">{links.length} of {MAX_SOCIAL_LINKS} channels</p>
            <button
              type="button"
              className="btn-secondary"
              onClick={addLink}
              disabled={links.length >= MAX_SOCIAL_LINKS || saving}
            >
              + Add channel
            </button>
          </div>
          {links.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-slate-400">
              No channels yet. Add one to show it on the Join Us page.
            </div>
          ) : (
            <div className="space-y-3">
              {links.map((link, index) => (
                <article key={link.id} className="rounded-xl border border-border bg-raised/40 p-3 sm:p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-200">Channel {index + 1}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        aria-label={`Move ${link.label || 'channel'} up`}
                        onClick={() => moveLink(index, -1)}
                        disabled={index === 0 || saving}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        aria-label={`Move ${link.label || 'channel'} down`}
                        onClick={() => moveLink(index, 1)}
                        disabled={index === links.length - 1 || saving}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm text-danger"
                        onClick={() => removeLink(link.id)}
                        disabled={saving}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="label">Platform or channel name</span>
                      <input
                        className="input"
                        value={link.label}
                        maxLength={50}
                        placeholder="e.g. Discord"
                        onChange={(event) => updateLink(link.id, { label: event.target.value })}
                        required
                      />
                    </label>
                    <label className="block">
                      <span className="label">Handle or short description <span className="text-slate-500">(optional)</span></span>
                      <input
                        className="input"
                        value={link.handle}
                        maxLength={80}
                        placeholder="e.g. @ffxaxis"
                        onChange={(event) => updateLink(link.id, { handle: event.target.value })}
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="label">URL</span>
                      <input
                        className="input"
                        type="url"
                        value={link.url}
                        maxLength={2048}
                        placeholder="https://"
                        onChange={(event) => updateLink(link.id, { url: event.target.value })}
                        required
                      />
                    </label>
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="flex justify-end">
            <button
              type="submit"
              className="btn-primary"
              disabled={saving || links.some((link) => !link.label.trim() || !link.url.trim())}
            >
              {saving ? 'Saving…' : 'Save social links'}
            </button>
          </div>
        </form>
      ) : (
        <div className="card text-sm text-slate-400">Social links could not be loaded.</div>
      )}
    </AdminShell>
  );
}
