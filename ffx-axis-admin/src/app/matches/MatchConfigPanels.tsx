'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  createMatchCategory,
  fetchMatchCategories,
  fetchMatchConfig,
  saveMatchFieldDefinitions,
  updateMatchCategory,
} from '@/lib/match-api';
import type { MatchCategory, MatchDefinitions, MatchFieldDefinition, MatchSection } from '@/lib/match-api';

const FIELD_TYPES: { value: string; label: string }[] = [
  { value: 'short_text', label: 'Short Text' },
  { value: 'long_text', label: 'Long Text' },
  { value: 'number', label: 'Number' },
  { value: 'yes_no', label: 'Yes / No' },
  { value: 'dropdown', label: 'Dropdown' },
  { value: 'multi_select', label: 'Multiple Selection' },
  { value: 'date', label: 'Date' },
  { value: 'time', label: 'Time' },
  { value: 'datetime', label: 'Date & Time' },
  { value: 'url', label: 'URL' },
  { value: 'image', label: 'Image' },
  { value: 'video', label: 'Video' },
];

export function MatchCategoriesPanel({ onNotice, onError }: { onNotice: (msg: string) => void; onError: (msg: string) => void }) {
  const [categories, setCategories] = useState<MatchCategory[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<'normal' | 'mtn' | 'htn' | 'true_adam' | 'nepal_best' | 'custom'>('custom');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setCategories(await fetchMatchCategories());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load categories');
    }
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (name.trim().length < 2) {
      onError('Category name must be at least 2 characters');
      return;
    }
    setCreating(true);
    try {
      await createMatchCategory({ name: name.trim(), description: description.trim(), kind, isActive: true });
      setName('');
      setDescription('');
      onNotice('Category created — it is available for new matches');
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  };

  const toggle = async (c: MatchCategory) => {
    try {
      await updateMatchCategory(c.id, { isActive: !c.isActive });
      onNotice(`Category ${c.isActive ? 'disabled' : 'enabled'}`);
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="card">
        <h2 className="mb-3 text-lg font-bold">Create a match category</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className="label">Name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Weekend Cup" />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Description</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <label className="label">Kind</label>
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="normal">Normal</option>
              <option value="mtn">MTN</option>
              <option value="htn">HTN</option>
              <option value="true_adam">True Adam</option>
              <option value="nepal_best">Nepal Best</option>
              <option value="custom">Custom</option>
            </select>
          </div>
        </div>
        <button className="btn-primary mt-3" disabled={creating} onClick={() => void create()}>
          {creating ? 'Creating…' : 'Create category'}
        </button>
      </div>

      <div className="card overflow-x-auto">
        <h2 className="mb-3 text-lg font-bold">Match categories</h2>
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-400">
            <tr>
              <th className="pb-2">Name</th>
              <th className="pb-2">Kind</th>
              <th className="pb-2">Matches</th>
              <th className="pb-2">Status</th>
              <th className="pb-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {categories.map((c) => (
              <tr key={c.id}>
                <td className="py-2 font-semibold">
                  {c.name} <span className="ml-1 font-mono text-xs text-slate-500">{c.id}</span>
                </td>
                <td className="py-2 text-slate-300">{c.kind}</td>
                <td className="py-2">{c.matchCount ?? 0}</td>
                <td className="py-2">
                  <span className={`badge ${c.isActive ? 'bg-success/10 text-success' : 'bg-slate-600/30 text-slate-400'}`}>{c.isActive ? 'ACTIVE' : 'DISABLED'}</span>
                </td>
                <td className="py-2">
                  <button className="btn-secondary btn-sm" onClick={() => void toggle(c)}>
                    {c.isActive ? 'Disable' : 'Enable'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MatchSettingsPanel({ onNotice, onError }: { onNotice: (msg: string) => void; onError: (msg: string) => void }) {
  const [defs, setDefs] = useState<MatchDefinitions | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const cfg = await fetchMatchConfig();
      setDefs(cfg.definitions);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load field definitions');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateSections = (next: MatchSection[]) => setDefs((d) => (d ? { ...d, sections: next } : d));
  const updateFields = (next: MatchFieldDefinition[]) => setDefs((d) => (d ? { ...d, fields: next } : d));

  const addSection = () => {
    if (!defs) return;
    const n = defs.sections.length + 1;
    updateSections([...defs.sections, { id: `custom_section_${Date.now().toString(36)}`, title: `Custom Section ${n}`, description: '', order: 100 + n, isActive: true, builtIn: false }]);
  };

  const addField = (sectionId: string) => {
    if (!defs) return;
    updateFields([
      ...defs.fields,
      { id: '', sectionId, label: 'New field', description: '', type: 'short_text', options: [], defaultValue: null, required: false, visible: true, order: defs.fields.length },
    ]);
  };

  const save = async () => {
    if (!defs) return;
    setSaving(true);
    try {
      const next = await saveMatchFieldDefinitions({ ...defs, version: defs.version + 1, sections: defs.sections, fields: defs.fields });
      setDefs(next);
      onNotice(`Field definitions saved (v${next.version}) — existing matches keep their stored values`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !defs) return <div className="mt-4 text-slate-400">Loading field definitions…</div>;

  return (
    <div className="mt-4 space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">Shared Match Field Builder</h2>
          <p className="text-xs text-slate-400">
          Versioned field definitions can be scoped to admin matches, creator matches, or both (v{defs.version}). Changing a definition never breaks existing matches — stored values are preserved.
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary btn-sm" onClick={addSection}>
            + Add section
          </button>
          <button className="btn-primary btn-sm" disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save definitions'}
          </button>
        </div>
      </div>

      {defs.sections
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((section) => (
          <div key={section.id} className="card">
            <div className="mb-3 grid gap-2 sm:grid-cols-5">
              <input
                className="input font-semibold sm:col-span-2"
                value={section.title}
                onChange={(e) => updateSections(defs.sections.map((s) => (s.id === section.id ? { ...s, title: e.target.value } : s)))}
              />
              <input
                className="input sm:col-span-2"
                placeholder="Section description"
                value={section.description}
                onChange={(e) => updateSections(defs.sections.map((s) => (s.id === section.id ? { ...s, description: e.target.value } : s)))}
              />
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  className="input w-20"
                  title="Order"
                  value={section.order}
                  onChange={(e) => updateSections(defs.sections.map((s) => (s.id === section.id ? { ...s, order: Number(e.target.value) || 0 } : s)))}
                />
                <label className="flex items-center gap-1 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={section.isActive}
                    onChange={(e) => updateSections(defs.sections.map((s) => (s.id === section.id ? { ...s, isActive: e.target.checked } : s)))}
                  />
                  Active
                </label>
              </div>
            </div>

            <div className="space-y-2">
              {defs.fields
                .filter((f) => f.sectionId === section.id)
                .sort((a, b) => a.order - b.order)
                .map((field, idx) => (
                  <div key={field.id || `new-${idx}`} className="grid gap-2 rounded-lg border border-border bg-raised p-2 sm:grid-cols-12">
                    <input
                      className="input sm:col-span-3"
                      placeholder="Field name"
                      value={field.label}
                      onChange={(e) => updateFields(defs.fields.map((f) => (f === field ? { ...f, label: e.target.value } : f)))}
                    />
                    <select
                      className="input sm:col-span-2"
                      value={field.type}
                      onChange={(e) => updateFields(defs.fields.map((f) => (f === field ? { ...f, type: e.target.value } : f)))}
                    >
                      {FIELD_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                    <input
                      className="input sm:col-span-3"
                      placeholder="Options (comma separated)"
                      value={(field.options ?? []).join(', ')}
                      onChange={(e) =>
                        updateFields(
                          defs.fields.map((f) => (f === field ? { ...f, options: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) } : f)),
                        )
                      }
                    />
                    <input
                      type="number"
                      className="input sm:col-span-1"
                      title="Order"
                      value={field.order}
                      onChange={(e) => updateFields(defs.fields.map((f) => (f === field ? { ...f, order: Number(e.target.value) || 0 } : f)))}
                    />
                    <label className="flex items-center gap-1 text-xs text-slate-300 sm:col-span-1">
                      <input type="checkbox" checked={field.visible} onChange={(e) => updateFields(defs.fields.map((f) => (f === field ? { ...f, visible: e.target.checked } : f)))} />
                      Visible
                    </label>
                    <label className="flex items-center gap-1 text-xs text-slate-300 sm:col-span-1">
                      <input type="checkbox" checked={field.required} onChange={(e) => updateFields(defs.fields.map((f) => (f === field ? { ...f, required: e.target.checked } : f)))} />
                      Req
                    </label>
                    <select
                      className="input sm:col-span-2"
                      aria-label={`${field.label} audience`}
                      value={(field.audience ?? ['admin']).slice().sort().join(',')}
                      onChange={(e) => updateFields(defs.fields.map((f) => (f === field ? {
                        ...f,
                        audience: e.target.value.split(',') as ('admin' | 'creator')[],
                      } : f)))}
                    >
                      <option value="admin">Admin only</option>
                      <option value="creator">Creator only</option>
                      <option value="admin,creator">Admin and creators</option>
                    </select>
                    <button className="text-danger sm:col-span-1" type="button" onClick={() => updateFields(defs.fields.filter((f) => f !== field))}>
                      ✕
                    </button>
                    <input
                      className="input sm:col-span-12"
                      placeholder="Field description (optional)"
                      value={field.description}
                      onChange={(e) => updateFields(defs.fields.map((f) => (f === field ? { ...f, description: e.target.value } : f)))}
                    />
                  </div>
                ))}
              <button type="button" className="btn-secondary btn-sm" onClick={() => addField(section.id)}>
                + Add field to {section.title}
              </button>
            </div>
          </div>
        ))}
    </div>
  );
}/* ------------------------------------------------------------------ */
/* Match settings panel (reminders, auto-expire, defaults)             */
/* ------------------------------------------------------------------ */

import { fetchMatchSettings, updateMatchSettings, type MatchSettingsData } from '@/lib/match-api';

export function MatchGeneralSettingsPanel({ onNotice, onError }: { onNotice: (msg: string) => void; onError: (msg: string) => void }) {
  const [settings, setSettings] = useState<MatchSettingsData | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setSettings(await fetchMatchSettings());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load settings');
    }
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!settings) return <div className="mt-4 text-slate-400">Loading settings…</div>;

  const patch = (p: Partial<MatchSettingsData>) => setSettings((s) => (s ? { ...s, ...p } : s));

  const save = async () => {
    setSaving(true);
    try {
      const next = await updateMatchSettings({
        reminderLeadMinutes: settings.reminderLeadMinutes,
        matchAutoExpireHours: settings.matchAutoExpireHours,
        ongoingMaxHours: settings.ongoingMaxHours,
        defaultDisputeHours: settings.defaultDisputeHours,
        defaultSquadSize: settings.defaultSquadSize,
        defaultCompetitionType: settings.defaultCompetitionType,
        registrationAutoCloseAtStart: settings.registrationAutoCloseAtStart,
        competitionTypes: settings.competitionTypes,
      });
      setSettings(next);
      onNotice('Match settings saved');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Match Settings</h2>
            <p className="text-xs text-slate-400">
              Reminders, auto-expiry and defaults applied to every competition type (reusable Match Management Engine).
            </p>
          </div>
          <button className="btn-primary btn-sm" disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label">Reminder before match (minutes)</label>
            <input type="number" min={0} max={1440} className="input" value={settings.reminderLeadMinutes} onChange={(e) => patch({ reminderLeadMinutes: Number(e.target.value) || 0 })} />
          </div>
          <div>
            <label className="label">Auto-expire after start (hours)</label>
            <input type="number" min={1} max={720} className="input" value={settings.matchAutoExpireHours} onChange={(e) => patch({ matchAutoExpireHours: Number(e.target.value) || 1 })} />
          </div>
          <div>
            <label className="label">Max Ongoing duration (hours) — auto-expires if not finalised</label>
            <input type="number" min={1} max={720} className="input" value={settings.ongoingMaxHours ?? 3} onChange={(e) => patch({ ongoingMaxHours: Number(e.target.value) || 1 })} />
          </div>
          <div>
            <label className="label">Default dispute window (hours)</label>
            <input type="number" min={0} max={720} className="input" value={settings.defaultDisputeHours} onChange={(e) => patch({ defaultDisputeHours: Number(e.target.value) || 0 })} />
          </div>
          <div>
            <label className="label">Default squad size</label>
            <input type="number" min={1} max={20} className="input" value={settings.defaultSquadSize} onChange={(e) => patch({ defaultSquadSize: Number(e.target.value) || 4 })} />
          </div>
          <div>
            <label className="label">Default competition type</label>
            <select className="input" value={settings.defaultCompetitionType} onChange={(e) => patch({ defaultCompetitionType: e.target.value })}>
              {settings.competitionTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-300 sm:pt-6">
            <input type="checkbox" checked={settings.registrationAutoCloseAtStart} onChange={(e) => patch({ registrationAutoCloseAtStart: e.target.checked })} />
            Registration closes at match start
          </label>
        </div>
      </div>

      <div className="card">
        <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">Competition types (future sections)</h3>
        <p className="mb-2 text-xs text-slate-400">
          The same Match Management Engine supports Fun Matches, tournaments and private competitions through configurable
          competition types. Add a type below and it appears in the Create Match form.
        </p>
        <div className="space-y-2">
          {settings.competitionTypes.map((t, i) => (
            <div key={`${t.id}-${i}`} className="grid gap-2 sm:grid-cols-4">
              <input className="input" value={t.id} onChange={(e) => patch({ competitionTypes: settings.competitionTypes.map((x, idx) => (idx === i ? { ...x, id: e.target.value } : x)) })} placeholder="id (e.g. fun)" />
              <input className="input sm:col-span-2" value={t.label} onChange={(e) => patch({ competitionTypes: settings.competitionTypes.map((x, idx) => (idx === i ? { ...x, label: e.target.value } : x)) })} placeholder="Label" />
              <button type="button" className="btn-danger btn-sm" onClick={() => patch({ competitionTypes: settings.competitionTypes.filter((_, idx) => idx !== i) })}>
                Remove
              </button>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => patch({ competitionTypes: [...settings.competitionTypes, { id: '', label: '' }] })}>
            + Add competition type
          </button>
        </div>
      </div>
    </div>
  );
}