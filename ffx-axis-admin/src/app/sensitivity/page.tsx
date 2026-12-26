'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import {
  PRESET_CATEGORIES,
  type AppSettings,
  type PresetCategory,
  type RamCategory,
  type Sensitivity,
  type SensitivityPreset,
} from '@/lib/types';

const SENS_KEYS: { key: keyof Sensitivity; label: string }[] = [
  { key: 'general', label: 'General' },
  { key: 'redDot', label: 'Red Dot' },
  { key: 'scope2x', label: '2x Scope' },
  { key: 'scope4x', label: '4x Scope' },
  { key: 'sniper', label: 'Sniper Scope' },
  { key: 'freeLook', label: 'Free Look' },
];

interface PresetForm {
  name: string;
  category: PresetCategory;
  ramCategory: string;
  dpi: string;
  sensitivity: Record<keyof Sensitivity, string>;
  isActive: boolean;
}

const DEFAULT_SENS: Record<keyof Sensitivity, string> = {
  general: '185',
  redDot: '178',
  scope2x: '183',
  scope4x: '172',
  sniper: '176',
  freeLook: '186',
};

function emptyForm(ramCategory: string): PresetForm {
  return {
    name: '',
    category: 'Default',
    ramCategory,
    dpi: '450',
    sensitivity: { ...DEFAULT_SENS },
    isActive: true,
  };
}

export default function SensitivityPage() {
  const [presets, setPresets] = useState<SensitivityPreset[]>([]);
  const [ramCategories, setRamCategories] = useState<RamCategory[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<PresetForm>(emptyForm('4GB'));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [rangeMin, setRangeMin] = useState('160');
  const [rangeMax, setRangeMax] = useState('190');

  const load = useCallback(async () => {
    try {
      const [presetsData, ramData, settingsData] = await Promise.all([
        apiRequest<{ presets: SensitivityPreset[] }>('/api/admin/presets'),
        apiRequest<{ ramCategories: RamCategory[] }>('/api/admin/ram-categories'),
        apiRequest<{ settings: AppSettings }>('/api/admin/settings'),
      ]);
      setPresets(presetsData.presets);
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

  const ramOptions = useMemo(
    () => (ramCategories.length > 0 ? ramCategories.map((c) => c.ramCategory) : ['2GB', '3GB', '4GB', '6GB', '8GB', '12GB']),
    [ramCategories],
  );

  const resetForm = () => {
    setEditingId(null);
    setForm(emptyForm(ramOptions[2] ?? '4GB'));
  };

  const startEdit = (preset: SensitivityPreset) => {
    setEditingId(preset.id);
    setForm({
      name: preset.name,
      category: preset.category,
      ramCategory: preset.ramCategory,
      dpi: String(preset.dpi),
      sensitivity: {
        general: String(preset.sensitivity.general),
        redDot: String(preset.sensitivity.redDot),
        scope2x: String(preset.sensitivity.scope2x),
        scope4x: String(preset.sensitivity.scope4x),
        sniper: String(preset.sensitivity.sniper),
        freeLook: String(preset.sensitivity.freeLook),
      },
      isActive: preset.isActive,
    });
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const sensitivityPayload = (): Sensitivity => ({
    general: Number(form.sensitivity.general),
    redDot: Number(form.sensitivity.redDot),
    scope2x: Number(form.sensitivity.scope2x),
    scope4x: Number(form.sensitivity.scope4x),
    sniper: Number(form.sensitivity.sniper),
    freeLook: Number(form.sensitivity.freeLook),
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (editingId) {
        await apiRequest(`/api/admin/presets/${editingId}`, {
          method: 'PATCH',
          body: {
            name: form.name,
            category: form.category,
            ramCategory: form.ramCategory,
            dpi: Number(form.dpi),
            sensitivity: sensitivityPayload(),
            isActive: form.isActive,
          },
        });
        setNotice('Preset updated');
      } else {
        await apiRequest('/api/admin/presets', {
          method: 'POST',
          body: {
            name: form.name,
            category: form.category,
            ramCategory: form.ramCategory,
            dpi: Number(form.dpi),
            sensitivity: sensitivityPayload(),
            isActive: form.isActive,
          },
        });
        setNotice('Preset created');
      }
      resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  /** Generates a draft preset with randomized distinct scope values (saved once). */
  const generate = async () => {
    if (!form.name.trim()) {
      setError('Give the preset a name before generating');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const data = await apiRequest<{ preset: SensitivityPreset }>('/api/admin/presets/generate', {
        method: 'POST',
        body: {
          name: form.name,
          category: form.category,
          ramCategory: form.ramCategory,
          dpi: Number(form.dpi),
          general: Number(form.sensitivity.general),
        },
      });
      setEditingId(data.preset.id);
      setForm({
        name: data.preset.name,
        category: data.preset.category,
        ramCategory: data.preset.ramCategory,
        dpi: String(data.preset.dpi),
        sensitivity: {
          general: String(data.preset.sensitivity.general),
          redDot: String(data.preset.sensitivity.redDot),
          scope2x: String(data.preset.sensitivity.scope2x),
          scope4x: String(data.preset.sensitivity.scope4x),
          sniper: String(data.preset.sensitivity.sniper),
          freeLook: String(data.preset.sensitivity.freeLook),
        },
        isActive: data.preset.isActive,
      });
      setNotice('Draft generated with randomized scope values — review and publish when ready.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (preset: SensitivityPreset) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/presets/${preset.id}/${preset.isActive ? 'unpublish' : 'publish'}`, {
        method: 'POST',
      });
      setNotice(`${preset.name} ${preset.isActive ? 'unpublished' : 'published'}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const remove = async (preset: SensitivityPreset) => {
    if (!window.confirm(`Delete preset "${preset.name}"?`)) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/presets/${preset.id}`, { method: 'DELETE' });
      setNotice('Preset deleted');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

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
      <PageHeader
        title="Sensitivity Management"
        subtitle="Manage presets, values, random ranges and publishing"
        action={<button className="btn-secondary" onClick={resetForm}>+ New preset</button>}
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      {/* Random range configuration */}
      <div className="mt-4 card">
        <h2 className="mb-3 text-lg font-bold">Random value range</h2>
        <p className="mb-3 text-sm text-slate-400">
          Scope settings (Red Dot … Free Look) are generated within this range.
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

      <div className="mt-5 grid gap-5 lg:grid-cols-[380px_1fr]">
        {/* Editor */}
        <form onSubmit={save} className="card space-y-3">
          <h2 className="text-lg font-bold">{editingId ? 'Edit preset' : 'Create preset'}</h2>
          <div>
            <label className="label">Name</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Category</label>
              <select
                className="input"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as PresetCategory })}
              >
                {PRESET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">RAM category</label>
              <select
                className="input"
                value={form.ramCategory}
                onChange={(e) => setForm({ ...form, ramCategory: e.target.value })}
              >
                {ramOptions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label">DPI</label>
            <input className="input" type="number" value={form.dpi} onChange={(e) => setForm({ ...form, dpi: e.target.value })} required />
          </div>

          <div className="grid grid-cols-2 gap-3">
            {SENS_KEYS.map(({ key, label }) => (
              <div key={key}>
                <label className="label">{label}</label>
                <input
                  className="input"
                  type="number"
                  value={form.sensitivity[key]}
                  min={key === 'general' ? 1 : 160}
                  max={key === 'general' ? 300 : 190}
                  onChange={(e) =>
                    setForm({ ...form, sensitivity: { ...form.sensitivity, [key]: e.target.value } })
                  }
                  required
                />
              </div>
            ))}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
            Published (visible in the app)
          </label>

          <div className="flex flex-wrap gap-2">
            <button className="btn-primary flex-1" disabled={saving}>
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create preset'}
            </button>
            <button type="button" className="btn-secondary" onClick={() => void generate()} disabled={saving}>
              🎲 Generate random
            </button>
            {editingId ? (
              <button type="button" className="btn-secondary" onClick={resetForm}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>

        {/* List */}
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-400">
              <tr>
                <th className="pb-2">Preset</th>
                <th className="pb-2">Cat · RAM</th>
                <th className="pb-2">DPI</th>
                <th className="pb-2">Gen</th>
                <th className="pb-2">Red</th>
                <th className="pb-2">2x</th>
                <th className="pb-2">4x</th>
                <th className="pb-2">Sniper</th>
                <th className="pb-2">Free</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {presets.map((preset) => (
                <tr key={preset.id}>
                  <td className="py-2">
                    <div className="font-semibold">{preset.name}</div>
                    <div className="text-xs text-slate-500">v{preset.version}</div>
                  </td>
                  <td className="py-2 text-xs text-slate-400">
                    {preset.category}
                    <br />
                    {preset.ramCategory}
                  </td>
                  <td className="py-2 font-semibold">{preset.dpi}</td>
                  <td className="py-2">{preset.sensitivity.general}</td>
                  <td className="py-2">{preset.sensitivity.redDot}</td>
                  <td className="py-2">{preset.sensitivity.scope2x}</td>
                  <td className="py-2">{preset.sensitivity.scope4x}</td>
                  <td className="py-2">{preset.sensitivity.sniper}</td>
                  <td className="py-2">{preset.sensitivity.freeLook}</td>
                  <td className="py-2">
                    <span className={`badge ${preset.isActive ? 'bg-success/10 text-success' : 'bg-slate-600/30 text-slate-400'}`}>
                      {preset.isActive ? 'Published' : 'Draft'}
                    </span>
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1.5">
                      <button className="btn-secondary btn-sm" onClick={() => startEdit(preset)}>
                        Edit
                      </button>
                      <button className="btn-secondary btn-sm" onClick={() => void togglePublish(preset)}>
                        {preset.isActive ? 'Unpublish' : 'Publish'}
                      </button>
                      <button className="btn-danger btn-sm" onClick={() => void remove(preset)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {presets.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-4 text-slate-400">
                    No presets yet. Create one or generate a draft.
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
