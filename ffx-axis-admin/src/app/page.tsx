'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { useAdminAuth } from '@/lib/auth-context';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { Overview } from '@/lib/types';

function StatCard({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="card">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 text-3xl font-extrabold text-white">{value}</div>
      {hint ? <div className="mt-1 text-xs text-slate-500">{hint}</div> : null}
    </div>
  );
}

export default function DashboardPage() {
  const { profile } = useAdminAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Wait until the admin session is verified before loading protected data.
    if (!profile) return;
    try {
      setData(await apiRequest<Overview>('/api/admin/overview'));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview');
    }
  }, [profile]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminShell>
      <PageHeader title="Dashboard" subtitle="FFx Axis at a glance" action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>} />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {!data && !error ? <div className="text-slate-400">Loading…</div> : null}

      {data ? (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
            <StatCard label="Registered users" value={data.totalUsers} />
            <StatCard label="Devices" value={data.totalDevices} hint="Detected device profiles" />
            <StatCard label="Published presets" value={data.publishedPresets} hint={`${data.totalPresets} total`} />
            <StatCard label="Free products" value={data.freeProducts} />
            <StatCard label="Premium products" value={data.premiumProducts} />
          </div>

          <div className="mt-6 card">
            <h2 className="mb-3 text-lg font-bold">Recent admin activity</h2>
            {data.recentActivity.length === 0 ? (
              <div className="text-sm text-slate-400">No admin activity recorded yet.</div>
            ) : (
              <div className="divide-y divide-border">
                {data.recentActivity.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-200">{entry.action}</div>
                      <div className="truncate text-xs text-slate-500">
                        {entry.target} · {entry.actorEmail || entry.actorUid}
                      </div>
                    </div>
                    <div className="whitespace-nowrap text-xs text-slate-500">
                      {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </AdminShell>
  );
}
