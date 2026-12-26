'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { DeviceOverride, Sensitivity } from '@/lib/types';

interface OverrideForm {
  deviceKey: string;
  manufacturer: string;
  model: string;
  ramCategory: string;
  dpiOverride: string;
  notes: string;
  general: string;
  redDot: string;
  scope2x: string;
  scope4x: string;
  sniper: string;
  freeLook: string;
}

const EMPTY: OverrideForm = {
  deviceKey: '',
  manufacturer: '',
  model: '',
  ramCategory: '6GB',
  dpiOverride: '',
  notes: '',
  general: '',
  redDot: '',
  scope2x: '',
  scope4x: '',
  sniper: '',
  freeLook: '',
};

const SENS_FIELDS: { key: keyof Sensitivity; label: string }[] = [
  { key: 'general', label: 'General' },
  { key: 'redDot', label: 'Red Dot' },
  { key: 'scope2x', label: '2x Scope' },
  { key: 'scope4x', label: '4x Scope' },
  { key: 'sniper', label: 'Sniper Scope' },
  { key: 'freeLook', label: 'Free Look' },
];

export default function OverridesPage() {
  const [overrides, setOverrides] = useState<DeviceOverride[]>([]);
  const [form, setForm] = useState<OverrideForm>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ overrides: DeviceOverride[] }>('/api/admin/device-overrides');
      setOverrides(data.overrides);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overrides');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const sensitivityOverride =
        form.general || form.redDot || form.scope2x || form.scope4x || form.sniper || form.freeLook
          ? {
            general: Number(form.general || 185),
            redDot: Number(form.redDot || 178),
            scope2x: Number(form.scope2x || 183),
            scope4x: Number(form.scope4x || 172),
            sniper: Number(form.sniper || 176),
            freeLook: Number(form.freeLook || 186),
          }
          : null;
      await apiRequest('/api/admin/device-overrides', {
        method: 'PUT',
        body: {
          deviceKey: form.deviceKey,
          manufacturer: form.manufacturer,
          model: form.model,
          ramCategory: form.ramCategory,
          dpiOverride: form.dpiOverride ? Number(form.dpiOverride) : null,
          sensitivityOverride,
          notes: form.notes,
        },
      });
      setNotice('Device override saved');
      setForm(EMPTY);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (override: DeviceOverride) => {
    if (!window.confirm(`Delete override for ${override.deviceKey}?`)) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/device-overrides/${encodeURIComponent(override.deviceKey)}`, {
        method: 'DELETE',
      });
      setNotice('Override deleted');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader title="Device-Specific Overrides" subtitle="Override recommendations for a specific device (RAM alone does not decide performance)" />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-5 lg:grid-cols-[380px_1fr]">
        <form onSubmit={save} className="card space-y-3">
          <h2 className="text-lg font-bold">Add / update override</h2>
          <div>
            <label className="label">Device key (manufacturer|model, lowercase)</label>
            <input
              className="input"
              value={form.deviceKey}
              onChange={(e) => setForm({ ...form, deviceKey: e.target.value })}
              placeholder="samsung|sm-g991b"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Manufacturer</label>
              <input className="input" value={form.manufacturer} onChange={(e) => setForm({ ...form, manufacturer: e.target.value })} />
            </div>
            <div>
              <label className="label">Model</label>
              <input className="input" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">RAM category</label>
              <input className="input" value={form.ramCategory} onChange={(e) => setForm({ ...form, ramCategory: e.target.value.toUpperCase() })} />
            </div>
            <div>
              <label className="label">DPI override (optional)</label>
              <input className="input" type="number" value={form.dpiOverride} onChange={(e) => setForm({ ...form, dpiOverride: e.target.value })} />
            </div>
          </div>
          <div className="text-xs font-semibold uppercase text-slate-400">Sensitivity override (optional)</div>
          <div className="grid grid-cols-2 gap-3">
            {SENS_FIELDS.map(({ key, label }) => (
              <div key={key}>
                <label className="label">{label}</label>
                <input
                  className="input"
                  type="number"
                  value={form[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                />
              </div>
            ))}
          </div>
          <div>
            <label className="label">Notes</label>
            <input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <button className="btn-primary w-full" disabled={saving}>
            {saving ? 'Saving…' : 'Save override'}
          </button>
        </form>

        <div className="space-y-3">
          {overrides.map((override) => (
            <div key={override.id} className="card">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-primaryBright">{override.deviceKey}</div>
                <button className="btn-danger btn-sm" onClick={() => void remove(override)}>
                  Delete
                </button>
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {override.ramCategory}
                {override.dpiOverride ? ` · DPI ${override.dpiOverride}` : ''}
                {override.notes ? ` · ${override.notes}` : ''}
              </div>
              {override.sensitivityOverride ? (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
                  {SENS_FIELDS.map(({ key, label }) => (
                    <span key={key}>
                      {label}: <b>{override.sensitivityOverride?.[key]}</b>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
          {overrides.length === 0 ? <div className="text-slate-400">No device overrides yet.</div> : null}
        </div>
      </div>
    </AdminShell>
  );
}
