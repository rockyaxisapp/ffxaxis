'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';

interface Release {
  id: string;
  versionName: string;
  versionCode: number;
  minSupportedVersionCode: number;
  mandatory: boolean;
  description: string;
  releaseNotes: { section: string; items: string[]; link?: string; linkTargetId?: string }[];
  downloadUrl: string;
  fallbackDownloadUrl: string;
  bannerUrl: string;
  sha256: string;
  published: boolean;
  publishedAt: string | null;
  createdAt: string | null;
  apkSize: number;
}

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

function authToken(): string {
  // The admin app stores its session token the same way apiRequest reads it.
  if (typeof window === 'undefined') return '';
  return (
    window.localStorage.getItem('ffx.admin.token') ??
    window.localStorage.getItem('ffx.session.v1') ??
    ''
  );
}

export default function AppReleasesPage() {
  const [releases, setReleases] = useState<Release[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [versionName, setVersionName] = useState('');
  const [versionCode, setVersionCode] = useState('');
  const [minSupported, setMinSupported] = useState('0');
  const [mandatory, setMandatory] = useState(false);
  const [description, setDescription] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [sha256, setSha256] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [publishNow, setPublishNow] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ releases: Release[] }>('/api/admin/app-releases?limit=50');
      setReleases(data.releases);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load releases');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const uploadApk = async () => {
    if (!file) throw new Error('Choose an .apk file first');
    const form = new FormData();
    form.append('file', file);
    const token = authToken();
    const res = await fetch(`${API_BASE}/api/admin/app-releases/upload-apk`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: form,
    });
    const payload = (await res.json().catch(() => null)) as { ok?: boolean; data?: { url: string; sha256: string }; error?: { message?: string } } | null;
    if (!res.ok || !payload?.ok || !payload.data) {
      throw new Error(payload?.error?.message ?? 'APK upload failed');
    }
    return payload.data;
  };

  const createRelease = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      let finalUrl = downloadUrl.trim();
      let finalSha = sha256.trim();
      if (file) {
        const up = await uploadApk();
        finalUrl = up.url;
        finalSha = up.sha256;
      }
      // Parse release notes as "Section: item; item" lines.
      const parsedNotes = releaseNotes
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [section, rest = ''] = line.split(':');
          return {
            section: (section ?? 'Changes').trim() || 'Changes',
            items: rest.split(';').map((s) => s.trim()).filter(Boolean),
          };
        });

      await apiRequest('/api/admin/app-releases', {
        method: 'POST',
        body: {
          versionName: versionName.trim(),
          versionCode: Number(versionCode),
          minSupportedVersionCode: Number(minSupported) || 0,
          mandatory,
          description: description.trim(),
          releaseNotes: parsedNotes,
          downloadUrl: finalUrl,
          fallbackDownloadUrl: fallbackUrl.trim(),
          sha256: finalSha || undefined,
          published: publishNow,
        },
      });
      setSuccess(`Release ${versionName} created.`);
      setVersionName('');
      setVersionCode('');
      setDescription('');
      setDownloadUrl('');
      setFallbackUrl('');
      setSha256('');
      setReleaseNotes('');
      setFile(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create release');
    } finally {
      setBusy(false);
    }
  };

  const togglePublish = async (r: Release) => {
    setBusy(true);
    try {
      await apiRequest(`/api/admin/app-releases/${r.id}/publish`, {
        method: 'POST',
        body: { published: !r.published },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update publish state');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (r: Release) => {
    if (typeof window !== 'undefined' && !window.confirm(`Delete release ${r.versionName}?`)) return;
    setBusy(true);
    try {
      await apiRequest(`/api/admin/app-releases/${r.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete release');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="APK Releases"
        subtitle="Upload and manage app versions; the app checks /api/app/update for updates"
        action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>}
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {success ? <Notice kind="success">{success}</Notice> : null}

      <div className="card mt-4">
        <h3 className="card-title">New release</h3>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <input className="input" placeholder="Version name (e.g. 1.2.0)" value={versionName} onChange={(e) => setVersionName(e.target.value)} />
          <input className="input" placeholder="Version code (integer, must increase)" value={versionCode} onChange={(e) => setVersionCode(e.target.value)} />
          <input className="input" placeholder="Minimum supported version code" value={minSupported} onChange={(e) => setMinSupported(e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={mandatory} onChange={(e) => setMandatory(e.target.checked)} /> Mandatory update
          </label>
          <input className="input" placeholder="Update description" value={description} onChange={(e) => setDescription(e.target.value)} />
          <input className="input" placeholder="Primary download URL (auto-filled from upload)" value={downloadUrl} onChange={(e) => setDownloadUrl(e.target.value)} />
          <input className="input" placeholder="Fallback download URL (optional)" value={fallbackUrl} onChange={(e) => setFallbackUrl(e.target.value)} />
          <input className="input" placeholder="SHA-256 (auto-filled from upload)" value={sha256} onChange={(e) => setSha256(e.target.value)} />
          <input type="file" accept=".apk" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={publishNow} onChange={(e) => setPublishNow(e.target.checked)} /> Publish immediately
          </label>
        </div>
        <textarea
          className="input mt-3"
          rows={4}
          placeholder="Release notes — one line per section, e.g.:&#10;New Features: Nearby Players; In-app updates&#10;Bug Fixes: Fixed chat keyboard"
          value={releaseNotes}
          onChange={(e) => setReleaseNotes(e.target.value)}
        />
        <button className="btn-primary mt-3" disabled={busy || !versionName.trim() || !versionCode} onClick={() => void createRelease()}>
          {busy ? 'Saving…' : 'Create Release'}
        </button>
      </div>

      <div className="card mt-4">
        <h3 className="card-title">Version history</h3>
        {loading ? (
          <p className="mt-3 opacity-70">Loading…</p>
        ) : releases.length === 0 ? (
          <p className="mt-3 opacity-70">No releases yet.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {releases.map((r) => (
              <div key={r.id} className="rounded border border-white/10 px-3 py-2">
                <div className="flex items-center justify-between">
                  <div className="font-semibold">
                    v{r.versionName} (code {r.versionCode}){r.mandatory ? ' · mandatory' : ''}
                  </div>
                  <span className="badge">{r.published ? 'published' : 'draft'}</span>
                </div>
                <div className="text-xs opacity-70">
                  min supported {r.minSupportedVersionCode} · {r.apkSize ? `${Math.round(r.apkSize / 1048576)} MB` : 'no size'} · {r.sha256 ? `sha256 ${r.sha256.slice(0, 12)}…` : 'no checksum'}
                </div>
                <div className="mt-2 flex gap-2">
                  <button className="btn-secondary" disabled={busy} onClick={() => void togglePublish(r)}>
                    {r.published ? 'Unpublish' : 'Publish'}
                  </button>
                  <button className="btn-secondary" disabled={busy} onClick={() => void remove(r)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
