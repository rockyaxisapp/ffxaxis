'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { AdminActivity } from '@/lib/types';

export default function ActivityPage() {
  const [activity, setActivity] = useState<AdminActivity[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ activity: AdminActivity[] }>('/api/admin/activity?limit=100');
      setActivity(data.activity);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load activity');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminShell>
      <PageHeader
        title="Admin Activity"
        subtitle="Audit log of important changes"
        action={
          <button className="btn-secondary" onClick={() => void load()}>
            Refresh
          </button>
        }
      />
      {error ? <Notice kind="error">{error}</Notice> : null}

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-400">
            <tr>
              <th className="pb-2">Action</th>
              <th className="pb-2">Target</th>
              <th className="pb-2">Admin</th>
              <th className="pb-2">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {activity.map((entry) => (
              <tr key={entry.id}>
                <td className="py-2 font-semibold text-slate-200">{entry.action}</td>
                <td className="py-2 text-slate-400">{entry.target}</td>
                <td className="py-2 text-slate-400">{entry.actorEmail || entry.actorUid}</td>
                <td className="py-2 text-xs text-slate-500">
                  {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : ''}
                </td>
              </tr>
            ))}
            {activity.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-4 text-slate-400">
                  No activity recorded yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
