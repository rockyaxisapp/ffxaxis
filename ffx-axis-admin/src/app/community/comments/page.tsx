'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { AdminComment, AdminReport } from '@/lib/community-types';

export default function CommentsPage() {
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [restrictUid, setRestrictUid] = useState('');
  const [restrictMode, setRestrictMode] = useState<'block' | 'restrict_temp' | 'restrict_permanent' | 'clear'>('restrict_temp');
  const [restrictHours, setRestrictHours] = useState('24');

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (showHidden) params.set('includeHidden', 'true');
      const [commentData, reportData] = await Promise.all([
        apiRequest<{ comments: AdminComment[] }>(`/api/admin/community/comments?${params.toString()}`),
        apiRequest<{ reports: AdminReport[] }>('/api/admin/community/reports'),
      ]);
      setComments(commentData.comments);
      setReports(reportData.reports);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load comments');
    }
  }, [search, showHidden]);

  useEffect(() => {
    void load();
  }, [load]);

  const hide = async (comment: AdminComment, hidden: boolean) => {
    try {
      await apiRequest(`/api/admin/community/comments/${comment.id}/hide`, {
        method: 'POST',
        body: { hidden, reason: hidden ? 'Moderated from dashboard' : '' },
      });
      setNotice(hidden ? 'Comment hidden' : 'Comment restored');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Moderation failed');
    }
  };

  const remove = async (comment: AdminComment) => {
    if (!window.confirm('Delete this comment and its replies?')) return;
    try {
      await apiRequest(`/api/admin/community/comments/${comment.id}`, { method: 'DELETE' });
      setNotice('Comment deleted');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const resolveReport = async (report: AdminReport, resolution: 'resolved' | 'dismissed') => {
    try {
      await apiRequest(`/api/admin/community/reports/${report.id}/resolve`, {
        method: 'POST',
        body: { resolution },
      });
      setNotice(`Report ${resolution}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Report update failed');
    }
  };

  const applyRestriction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restrictUid.trim()) return;
    try {
      await apiRequest(`/api/admin/community/users/${encodeURIComponent(restrictUid.trim())}/comment-restriction`, {
        method: 'POST',
        body: {
          mode: restrictMode,
          hours: restrictMode === 'restrict_temp' ? Number(restrictHours) || 24 : undefined,
          reason: 'Moderation decision',
        },
      });
      setNotice(`Restriction applied (${restrictMode})`);
      setRestrictUid('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restriction failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Comment Management"
        subtitle="Moderate comments, review reports and restrict abusive users"
        action={
          <button className="btn-secondary" onClick={() => void load()}>
            Refresh
          </button>
        }
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <div className="card">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <input
                className="input max-w-xs"
                placeholder="Search comments or authors…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
                Show hidden
              </label>
            </div>

            <div className="divide-y divide-border">
              {comments.map((comment) => (
                <div key={comment.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-primaryBright">
                        @{comment.author.username}
                        <span className="ml-2 text-xs font-normal text-slate-500">
                          {comment.author.uid} · {comment.createdAt ? new Date(comment.createdAt).toLocaleString() : ''}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-200">{comment.body}</p>
                      <div className="mt-1 text-xs text-slate-500">
                        ♥ {comment.likeCount} · replies {comment.replyCount}
                        {comment.parentId ? ' · reply' : ''}
                        {comment.hidden ? ' · HIDDEN' : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <button className="btn-secondary btn-sm" onClick={() => void hide(comment, !comment.hidden)}>
                        {comment.hidden ? 'Restore' : 'Hide'}
                      </button>
                      <button className="btn-danger btn-sm" onClick={() => void remove(comment)}>
                        Delete
                      </button>
                    </div>
                  </div>
                  {comment.replyCount > 0 ? (
                    <div className="mt-2 pl-4 text-xs text-slate-500">
                      {comment.replyCount} repl{comment.replyCount === 1 ? 'y' : 'ies'} — expand on mobile
                    </div>
                  ) : null}
                </div>
              ))}
              {comments.length === 0 ? <div className="py-3 text-sm text-slate-400">No comments found.</div> : null}
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <div className="card">
            <h2 className="mb-3 text-lg font-bold">Reported comments ({reports.length})</h2>
            {reports.map((report) => (
              <div key={report.id} className="mb-3 rounded-lg border border-border p-3 text-sm">
                <div className="font-semibold text-warning">
                  {report.reason} · {report.status}
                </div>
                <div className="text-xs text-slate-500">
                  comment {report.commentId.slice(0, 8)}… · reporter {report.reporterUid.slice(0, 8)}…
                </div>
                {report.details ? <div className="mt-1 text-xs text-slate-300">{report.details}</div> : null}
                {report.status === 'open' ? (
                  <div className="mt-2 flex gap-2">
                    <button className="btn-secondary btn-sm" onClick={() => void resolveReport(report, 'resolved')}>
                      Resolve
                    </button>
                    <button className="btn-secondary btn-sm" onClick={() => void resolveReport(report, 'dismissed')}>
                      Dismiss
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
            {reports.length === 0 ? <div className="text-sm text-slate-400">No reports.</div> : null}
          </div>

          <form onSubmit={applyRestriction} className="card space-y-3">
            <h2 className="text-lg font-bold">Restrict a user from commenting</h2>
            <div>
              <label className="label">User UID</label>
              <input
                className="input"
                value={restrictUid}
                onChange={(e) => setRestrictUid(e.target.value)}
                placeholder="Firebase uid"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Mode</label>
                <select
                  className="input"
                  value={restrictMode}
                  onChange={(e) => setRestrictMode(e.target.value as typeof restrictMode)}
                >
                  <option value="restrict_temp">Temporary</option>
                  <option value="restrict_permanent">Permanent</option>
                  <option value="block">Block</option>
                  <option value="clear">Clear restriction</option>
                </select>
              </div>
              {restrictMode === 'restrict_temp' ? (
                <div>
                  <label className="label">Hours</label>
                  <input className="input" type="number" value={restrictHours} onChange={(e) => setRestrictHours(e.target.value)} />
                </div>
              ) : null}
            </div>
            <button className="btn-primary w-full">Apply restriction</button>
          </form>
        </div>
      </div>
    </AdminShell>
  );
}
