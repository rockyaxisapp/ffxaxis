'use client';

import { useCallback, useEffect, useState } from 'react';

import { fetchMatchReports, updateMatchReport } from '@/lib/match-api';
import type { MatchReportData } from '@/lib/match-api';

function fmt(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function Badge({ status }: { status: string }) {
  const cls = status === 'resolved' ? 'bg-success/10 text-success' : status === 'rejected' ? 'bg-danger/10 text-danger' : status === 'reviewing' ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primaryBright';
  return <span className={`badge ${cls}`}>{status.toUpperCase()}</span>;
}

/** Reports & Moderation panel (home tab of the matches admin). */
export function MatchReportsPanel({ onError, onNotice }: { onError: (msg: string) => void; onNotice: (msg: string) => void }) {
  const [reports, setReports] = useState<MatchReportData[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [matchFilter, setMatchFilter] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<MatchReportData | null>(null);
  const [note, setNote] = useState('');
  const [resolution, setResolution] = useState('');
  const [action, setAction] = useState<'none' | 'warn' | 'suspend_team' | 'ban_team' | 'suspend_player'>('none');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchMatchReports({ status: status || undefined, type: type || undefined, matchId: matchFilter.trim() || undefined, q: q.trim() || undefined });
      setReports(data.reports);
      setTotal(data.total);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load reports');
    } finally {
      setLoading(false);
    }
  }, [status, type, matchFilter, q, onError]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 300);
    return () => clearTimeout(t);
  }, [load]);

  const openReport = (r: MatchReportData) => {
    setSelected(r);
    setNote(r.adminNote ?? '');
    setResolution(r.resolution ?? '');
    setAction('none');
    setReason('');
  };

  const apply = async (patch: { status?: MatchReportData['status'] }) => {
    if (!selected) return;
    if (action !== 'none' && typeof window !== 'undefined' && !window.confirm(`Apply moderation action "${action}" to the reported target?`)) return;
    setSaving(true);
    try {
      const updated = await updateMatchReport(selected.id, {
        ...(patch.status ? { status: patch.status } : {}),
        adminNote: note,
        resolution,
        action,
        reason,
      });
      onNotice(`Report updated: ${updated.status}`);
      setSelected(updated);
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="card">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="label">Search</label>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title / reporter / match id" />
          </div>
          <div>
            <label className="label">Match ID</label>
            <input className="input" value={matchFilter} onChange={(e) => setMatchFilter(e.target.value)} placeholder="Filter by match id" />
          </div>
          <div>
            <label className="label">Status</label>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              {['pending', 'reviewing', 'resolved', 'rejected'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Type</label>
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All</option>
              {['player', 'team', 'match', 'other'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end text-xs text-slate-400">
            {loading ? 'Loading…' : `${total} reports`}
          </div>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-400">
            <tr>
              <th className="pb-2">Report</th>
              <th className="pb-2">Type</th>
              <th className="pb-2">Match</th>
              <th className="pb-2">Reporter</th>
              <th className="pb-2">Status</th>
              <th className="pb-2">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {reports.map((r) => (
              <tr key={r.id} className={`cursor-pointer hover:bg-raised ${selected?.id === r.id ? 'bg-raised' : ''}`} onClick={() => openReport(r)}>
                <td className="py-2 font-semibold">{r.title}</td>
                <td className="py-2 text-slate-300">{r.type}</td>
                <td className="py-2 font-mono text-xs text-slate-400">{r.matchId || '—'}</td>
                <td className="py-2 text-slate-300">@{r.reportedByName || '—'}</td>
                <td className="py-2">
                  <Badge status={r.status} />
                </td>
                <td className="py-2 text-xs text-slate-400">{fmt(r.createdAt)}</td>
              </tr>
            ))}
            {reports.length === 0 && !loading ? (
              <tr>
                <td colSpan={6} className="py-4 text-slate-400">
                  No reports match these filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {selected ? (
        <div className="card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-lg font-bold">{selected.title}</div>
              <div className="text-xs text-slate-400">
                {selected.type} report · by @{selected.reportedByName} · {fmt(selected.createdAt)}
              </div>
            </div>
            <button className="btn-secondary btn-sm" onClick={() => setSelected(null)}>
              Close
            </button>
          </div>
          <p className="text-sm text-slate-300">{selected.description}</p>
          {selected.targetTeamId ? <div className="text-xs text-slate-400">Target team: <span className="font-mono">{selected.targetTeamId}</span></div> : null}
          {selected.targetPlayerUid ? <div className="text-xs text-slate-400">Target player: <span className="font-mono">{selected.targetPlayerUid}</span></div> : null}
          {selected.matchId ? <div className="text-xs text-slate-400">Match: <span className="font-mono">{selected.matchId}</span></div> : null}
          {selected.evidence.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {selected.evidence.map((e, i) => (
                <a key={i} href={e.url} target="_blank" rel="noreferrer" className="badge bg-primary/10 text-primaryBright underline">
                  {e.kind} evidence {i + 1}
                </a>
              ))}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Private admin note</label>
              <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div>
              <label className="label">Resolution</label>
              <textarea className="input" rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Outcome shown to reporter" />
            </div>
            <div>
              <label className="label">Moderation action</label>
              <select className="input" value={action} onChange={(e) => setAction(e.target.value as typeof action)}>
                <option value="none">None</option>
                <option value="warn">Warn (record only)</option>
                <option value="suspend_team">Suspend reported team</option>
                <option value="ban_team">Ban reported team</option>
                <option value="suspend_player">Record player suspension</option>
              </select>
            </div>
            <div>
              <label className="label">Reason</label>
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary btn-sm" disabled={saving} onClick={() => void apply({ status: 'reviewing' })}>
              Mark reviewing
            </button>
            <button className="btn-primary btn-sm" disabled={saving} onClick={() => void apply({ status: 'resolved', ...(action === 'none' ? { action: 'warn' as const } : {}) })}>
              Resolve
            </button>
            <button className="btn-danger btn-sm" disabled={saving} onClick={() => void apply({ status: 'rejected' })}>
              Reject
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}