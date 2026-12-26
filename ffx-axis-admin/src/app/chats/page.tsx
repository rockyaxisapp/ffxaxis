'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';

interface ChatStats {
  totalConversations: number;
  privateConversations: number;
  groupConversations: number;
  totalGroups: number;
  officialGroups: number;
  globallyPinnedGroups: number;
  featuredGroups: number;
  totalMembers: number;
  totalMessages: number;
  openReports: number;
  reportedUsers: number;
  reportedMessages: number;
  restrictedUsers: number;
  totalCalls: number;
  voiceCalls: number;
  videoCalls: number;
  missedCalls: number;
}

interface ChatReport {
  id: string;
  targetType: 'user' | 'message' | 'group';
  targetId: string;
  reporterId: string;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  note: string;
  createdAt: string | null;
  messageSnapshot: { conversationId: string; senderId: string; text: string; type: string; createdAt: string | null } | null;
}

interface ChatSettings {
  messagingEnabled: boolean;
  maxUploadMb: number;
  maxMessageLength: number;
  maxGroupMembers: number;
  maxGroupsPerUser: number;
  allowedFileTypes: string[];
  messagesPerMinute: number;
  callsEnabled: boolean;
  groupCallsEnabled: boolean;
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="card">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-extrabold">{value}</div>
    </div>
  );
}

export default function ChatsAdminPage() {
  const [stats, setStats] = useState<ChatStats | null>(null);
  const [reports, setReports] = useState<ChatReport[]>([]);
  const [settings, setSettings] = useState<ChatSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [restrictUid, setRestrictUid] = useState('');
  const [restrictMode, setRestrictMode] = useState<'suspend' | 'restrict_temp' | 'restrict_permanent' | 'clear'>('restrict_temp');
  const [restrictHours, setRestrictHours] = useState('24');

  const load = useCallback(async () => {
    try {
      const [overview, reportData, settingsData] = await Promise.all([
        apiRequest<ChatStats>('/api/admin/chats/overview'),
        apiRequest<{ reports: ChatReport[] }>('/api/admin/chats/reports'),
        apiRequest<{ settings: ChatSettings }>('/api/admin/chats/settings'),
      ]);
      setStats(overview);
      setReports(reportData.reports);
      setSettings(settingsData.settings);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load chats');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const moderate = async (report: ChatReport, status: 'resolved' | 'dismissed' | 'open') => {
    setNotice(null);
    try {
      await apiRequest(`/api/admin/chats/reports/${report.id}`, {
        method: 'PATCH',
        body: { status, note: '' },
      });
      setNotice(`Report ${status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Moderation failed');
    }
  };

  const restrictUser = async () => {
    setNotice(null);
    try {
      await apiRequest(`/api/admin/chats/users/${encodeURIComponent(restrictUid)}/restriction`, {
        method: 'POST',
        body: { mode: restrictMode, hours: Number(restrictHours) || 24, reason: 'Admin moderation' },
      });
      setNotice(`Restriction ${restrictMode} applied`);
      setRestrictUid('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restriction failed');
    }
  };

  const saveSettings = async (patch: Partial<ChatSettings>) => {
    setNotice(null);
    try {
      const data = await apiRequest<{ settings: ChatSettings }>('/api/admin/chats/settings', {
        method: 'PATCH',
        body: patch,
      });
      setSettings(data.settings);
      setNotice('Chat settings saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader title="Chats Management" subtitle="Moderation, limits and usage statistics" action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>} />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      {stats ? (
        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-6">
          <Stat label="Conversations" value={stats.totalConversations} />
          <Stat label="Private chats" value={stats.privateConversations} />
          <Stat label="Group chats" value={stats.groupConversations} />
          <Stat label="Messages" value={stats.totalMessages} />
          <Stat label="Members" value={stats.totalMembers} />
          <Stat label="Open reports" value={stats.openReports} />
          <Stat label="Reported users" value={stats.reportedUsers} />
          <Stat label="Reported messages" value={stats.reportedMessages} />
          <Stat label="Restricted users" value={stats.restrictedUsers} />
          <Stat label="Total calls" value={stats.totalCalls} />
          <Stat label="Voice calls" value={stats.voiceCalls} />
          <Stat label="Video / missed" value={`${stats.videoCalls} / ${stats.missedCalls}`} />
        </div>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <div className="card">
            <h2 className="mb-1 text-lg font-bold">Reports (authorized moderation only)</h2>
            <p className="mb-3 text-xs text-slate-400">
              Admins cannot browse private conversations. Only the reported content snapshot is shown here.
            </p>
            <div className="space-y-3">
              {reports.map((report) => (
                <div key={report.id} className="rounded-xl border border-border bg-raised p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="badge bg-primary/10 text-primaryBright">{report.targetType}</span>
                    <span className={`badge ${report.status === 'open' ? 'bg-warning/10 text-warning' : 'bg-success/10 text-success'}`}>
                      {report.status}
                    </span>
                    <span className="text-xs text-slate-400">reason: {report.reason}</span>
                    <span className="ml-auto text-xs text-slate-500">
                      {report.createdAt ? new Date(report.createdAt).toLocaleString() : ''}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    target: {report.targetId} · reporter: {report.reporterId}
                  </div>
                  {report.messageSnapshot ? (
                    <div className="mt-2 rounded-lg border border-border bg-surface p-2 text-sm">
                      <div className="text-xs text-slate-500">
                        Reported message ({report.messageSnapshot.type}) from {report.messageSnapshot.senderId}
                      </div>
                      <div>{report.messageSnapshot.text || '[non-text content]'}</div>
                    </div>
                  ) : null}
                  {report.details ? <div className="mt-1 text-xs text-slate-400">{report.details}</div> : null}
                  <div className="mt-2 flex gap-2">
                    <button className="btn-secondary btn-sm" onClick={() => void moderate(report, 'resolved')}>
                      Resolve
                    </button>
                    <button className="btn-secondary btn-sm" onClick={() => void moderate(report, 'dismissed')}>
                      Dismiss
                    </button>
                    {report.status !== 'open' ? (
                      <button className="btn-secondary btn-sm" onClick={() => void moderate(report, 'open')}>
                        Reopen
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              {reports.length === 0 ? <div className="text-sm text-slate-400">No reports.</div> : null}
            </div>
          </div>

          <div className="card">
            <h2 className="mb-3 text-lg font-bold">Messaging restriction</h2>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="label">User UID</label>
                <input className="input w-56" value={restrictUid} onChange={(e) => setRestrictUid(e.target.value)} placeholder="uid" />
              </div>
              <div>
                <label className="label">Mode</label>
                <select className="input w-44" value={restrictMode} onChange={(e) => setRestrictMode(e.target.value as ChatSettings extends never ? never : typeof restrictMode)}>
                  <option value="restrict_temp">Temporary</option>
                  <option value="suspend">Suspend</option>
                  <option value="restrict_permanent">Permanent</option>
                  <option value="clear">Clear restriction</option>
                </select>
              </div>
              <div>
                <label className="label">Hours (temporary)</label>
                <input className="input w-24" type="number" value={restrictHours} onChange={(e) => setRestrictHours(e.target.value)} />
              </div>
              <button className="btn-primary" disabled={!restrictUid} onClick={() => void restrictUser()}>
                Apply
              </button>
            </div>
          </div>
        </div>

        {settings ? (
          <div className="card space-y-3">
            <h2 className="text-lg font-bold">Messaging limits</h2>
            <Toggle label="Messaging enabled" checked={settings.messagingEnabled} onChange={(v) => void saveSettings({ messagingEnabled: v })} />
            <Toggle label="Calls enabled" checked={settings.callsEnabled} onChange={(v) => void saveSettings({ callsEnabled: v })} />
            <Toggle label="Group calls enabled" checked={settings.groupCallsEnabled} onChange={(v) => void saveSettings({ groupCallsEnabled: v })} />
            <NumberField label="Max upload (MB)" value={settings.maxUploadMb} onSave={(v) => void saveSettings({ maxUploadMb: v })} />
            <NumberField label="Max message length" value={settings.maxMessageLength} onSave={(v) => void saveSettings({ maxMessageLength: v })} />
            <NumberField label="Messages per minute" value={settings.messagesPerMinute} onSave={(v) => void saveSettings({ messagesPerMinute: v })} />
            <NumberField label="Max group members" value={settings.maxGroupMembers} onSave={(v) => void saveSettings({ maxGroupMembers: v })} />
            <NumberField label="Max groups per user" value={settings.maxGroupsPerUser} onSave={(v) => void saveSettings({ maxGroupsPerUser: v })} />
            <div>
              <label className="label">Allowed file types</label>
              <div className="flex flex-wrap gap-2">
                {['image', 'video', 'audio', 'file'].map((type) => {
                  const on = settings.allowedFileTypes.includes(type);
                  return (
                    <button
                      key={type}
                      className={`btn-sm ${on ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => {
                        const next = on
                          ? settings.allowedFileTypes.filter((t) => t !== type)
                          : [...settings.allowedFileTypes, type];
                        void saveSettings({ allowedFileTypes: next });
                      }}
                    >
                      {type}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AdminShell>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between text-sm">
      <span className="text-slate-300">{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function NumberField({ label, value, onSave }: { label: string; value: number; onSave: (v: number) => void }) {
  const [next, setNext] = useState(String(value));
  useEffect(() => setNext(String(value)), [value]);
  return (
    <div className="flex items-end gap-2">
      <div className="flex-1">
        <label className="label">{label}</label>
        <input className="input" type="number" value={next} onChange={(e) => setNext(e.target.value)} />
      </div>
      <button className="btn-secondary btn-sm" onClick={() => onSave(Number(next))}>
        Save
      </button>
    </div>
  );
}
