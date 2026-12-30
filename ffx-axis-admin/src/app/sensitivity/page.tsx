'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { AppSettings, RamCategory } from '@/lib/types';

export default function SensitivityPage() {
  const [ramCategories, setRamCategories] = useState<RamCategory[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rangeMin, setRangeMin] = useState('160');
  const [rangeMax, setRangeMax] = useState('190');

  const load = useCallback(async () => {
    try {
      const [ramData, settingsData] = await Promise.all([
        apiRequest<{ ramCategories: RamCategory[] }>('/api/admin/ram-categories'),
        apiRequest<{ settings: AppSettings }>('/api/admin/settings'),
      ]);
      setRamCategories(ramData.ramCategories);
      setSettings(settingsData.settings);
      setRangeMin(String(settingsData.settings.sensitivityRange.min));
      setRangeMax(String(settingsData.settings.sensitivityRange.max));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveRange = async () => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: { sensitivityRange: { min: Number(rangeMin), max: Number(rangeMax) } },
      });
      setNotice('Random value range saved');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Range update failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader title="Sensitivity Management" subtitle="Configure the scope value range and RAM-based DPI recommendations" />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      {/* Random range configuration */}
      <div className="mt-4 card">
        <h2 className="mb-3 text-lg font-bold">Random value range</h2>
        <p className="mb-3 text-sm text-slate-400">
          Scope settings (Red Dot … Free Look) are derived deterministically per RAM category within this range.
          Current: {settings?.sensitivityRange.min}–{settings?.sensitivityRange.max}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label">Min (160–190)</label>
            <input className="input w-28" type="number" min={160} max={190} value={rangeMin} onChange={(e) => setRangeMin(e.target.value)} />
          </div>
          <div>
            <label className="label">Max (160–190)</label>
            <input className="input w-28" type="number" min={160} max={190} value={rangeMax} onChange={(e) => setRangeMax(e.target.value)} />
          </div>
          <button className="btn-primary" onClick={() => void saveRange()}>
            Save range
          </button>
        </div>
      </div>

      <div className="mt-5 card overflow-x-auto">
        <h2 className="mb-3 text-lg font-bold">RAM categories &amp; DPI</h2>
        <p className="mb-3 text-sm text-slate-400">
          Manage DPI recommendations per RAM category on the{' '}
          <a className="text-primaryBright underline" href="/devices">Device &amp; DPI</a> page.
        </p>
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-400">
            <tr>
              <th className="pb-2">RAM</th>
              <th className="pb-2">Label</th>
              <th className="pb-2">DPI</th>
              <th className="pb-2">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {ramCategories.map((category) => (
              <tr key={category.id}>
                <td className="py-2 font-semibold">{category.ramCategory}</td>
                <td className="py-2 text-slate-400">{category.label}</td>
                <td className="py-2 font-semibold">{category.dpi}</td>
                <td className="py-2">
                  <span className={`badge ${category.isActive ? 'bg-success/10 text-success' : 'bg-slate-600/30 text-slate-400'}`}>
                    {category.isActive ? 'Active' : 'Inactive'}
                  </span>
                </td>
              </tr>
            ))}
            {ramCategories.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-4 text-slate-400">No RAM categories configured.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
