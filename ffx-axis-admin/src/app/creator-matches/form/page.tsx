'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';

interface FieldOption { value: string; label: string; order: number }
interface FieldDef {
  id: string;
  key: string;
  label: string;
  description: string;
  placeholder: string;
  type: string;
  required: boolean;
  enabled: boolean;
  order: number;
  options: FieldOption[];
  defaultValue?: string | number | boolean | string[];
  min?: number;
  max?: number;
  mapTo?: string;
}
interface OptionItem { id: string; label: string; enabled: boolean; order: number }
interface Config {
  enabled: boolean;
  allowedTypes: string[];
  fields: Record<string, { enabled: boolean; required: boolean; label?: string }>;
  formFields?: FieldDef[];
  matchTypes?: OptionItem[];
  maps?: OptionItem[];
  gameModes?: OptionItem[];
  requireApproval: boolean;
}

const FIELD_TYPES = [
  'text', 'number', 'textarea', 'select', 'single_choice', 'multi_choice',
  'date', 'time', 'datetime', 'image_upload', 'video_upload', 'image_url', 'video_url', 'toggle',
];
const SELECTION_TYPES = ['select', 'single_choice', 'multi_choice'];

const labelFor = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export default function CreatorFormBuilderPage() {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await apiRequest<{ config: Config }>('/api/admin/creator-matches/config');
      setConfig({
        ...data.config,
        formFields: data.config.formFields ?? [],
        matchTypes: data.config.matchTypes ?? [],
        maps: data.config.maps ?? [],
        gameModes: data.config.gameModes ?? [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!config) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/creator-matches/config', {
        method: 'PATCH',
        body: {
          formFields: config.formFields ?? [],
          matchTypes: config.matchTypes ?? [],
          maps: config.maps ?? [],
          gameModes: config.gameModes ?? [],
        },
      });
      setNotice('Creator form saved');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (!config) {
    return (
      <AdminShell>
        <PageHeader title="Creator Match Form Builder" subtitle="Dynamic fields and game configuration" />
        {error ? <Notice kind="error">{error}</Notice> : null}
        <p className="mt-4 text-slate-400">{error ? '' : 'Loading…'}</p>
      </AdminShell>
    );
  }

  const fields = config.formFields ?? [];
  const setFields = (next: FieldDef[]) => setConfig({ ...config, formFields: next });

  const addField = () => {
    const id = `f_${Date.now().toString(36)}`;
    setFields([
      ...fields,
      { id, key: id, label: 'New field', description: '', placeholder: '', type: 'text', required: false, enabled: true, order: fields.length, options: [] },
    ]);
  };
  const updateField = (id: string, patch: Partial<FieldDef>) => setFields(fields.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const removeField = (id: string) => setFields(fields.filter((f) => f.id !== id));
  const moveField = (id: string, dir: -1 | 1) => {
    const sorted = fields.slice().sort((a, b) => a.order - b.order);
    const i = sorted.findIndex((f) => f.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sorted.length) return;
    [sorted[i], sorted[j]] = [sorted[j]!, sorted[i]!];
    setFields(sorted.map((f, idx) => ({ ...f, order: idx })));
  };
  const addOption = (id: string) => updateField(id, { options: [...(fields.find((f) => f.id === id)?.options ?? []), { value: '', label: '', order: 0 }] });
  const updateOption = (id: string, oi: number, patch: Partial<FieldOption>) =>
    updateField(id, { options: (fields.find((f) => f.id === id)?.options ?? []).map((o, i) => (i === oi ? { ...o, ...patch } : o)) });
  const removeOption = (id: string, oi: number) =>
    updateField(id, { options: (fields.find((f) => f.id === id)?.options ?? []).filter((_, i) => i !== oi) });

  const optionList = (key: 'matchTypes' | 'maps' | 'gameModes', title: string) => {
    const list = config[key] ?? [];
    const setList = (next: OptionItem[]) => setConfig({ ...config, [key]: next });
    return (
      <div className="card mt-4 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="btn-secondary btn-sm" onClick={() => setList([...list, { id: `opt_${Date.now().toString(36)}`, label: 'New option', enabled: true, order: list.length }])}>+ Add option</button>
        </div>
        {list.map((o, i) => (
          <div key={o.id} className="flex flex-wrap items-center gap-2">
            <input className="input" placeholder="id" value={o.id} onChange={(e) => setList(list.map((x, idx) => (idx === i ? { ...x, id: e.target.value } : x)))} />
            <input className="input" placeholder="label" value={o.label} onChange={(e) => setList(list.map((x, idx) => (idx === i ? { ...x, label: e.target.value } : x)))} />
            <input type="number" className="input" style={{ width: 70 }} value={o.order} onChange={(e) => setList(list.map((x, idx) => (idx === i ? { ...x, order: Number(e.target.value) || 0 } : x)))} />
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={o.enabled} onChange={(e) => setList(list.map((x, idx) => (idx === i ? { ...x, enabled: e.target.checked } : x)))} />enabled</label>
            <button className="btn-secondary btn-sm" onClick={() => setList(list.filter((_, idx) => idx !== i))}>✕</button>
          </div>
        ))}
        {list.length === 0 ? <p className="text-xs text-slate-400">No options.</p> : null}
      </div>
    );
  };

  return (
    <AdminShell>
      <PageHeader title="Creator Match Form Builder" subtitle="Fully dynamic creator creation form — add/edit/reorder fields and game options" action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>} />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="card mt-4 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Dynamic fields ({fields.length})</h2>
          <button className="btn-primary btn-sm" onClick={addField}>+ Add field</button>
        </div>
        {fields.slice().sort((a, b) => a.order - b.order).map((f) => (
          <div key={f.id} className="rounded border border-white/10 p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input className="input" placeholder="key" value={f.key} onChange={(e) => updateField(f.id, { key: e.target.value })} style={{ width: 140 }} />
              <input className="input" placeholder="Label" value={f.label} onChange={(e) => updateField(f.id, { label: e.target.value })} />
              <select className="input" value={f.type} onChange={(e) => updateField(f.id, { type: e.target.value })} style={{ width: 160 }}>
                {FIELD_TYPES.map((t) => <option key={t} value={t}>{labelFor(t)}</option>)}
              </select>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={f.required} onChange={(e) => updateField(f.id, { required: e.target.checked })} />required</label>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={f.enabled} onChange={(e) => updateField(f.id, { enabled: e.target.checked })} />enabled</label>
              <input type="number" className="input" style={{ width: 60 }} value={f.order} onChange={(e) => updateField(f.id, { order: Number(e.target.value) || 0 })} />
              <button className="btn-secondary btn-sm" onClick={() => moveField(f.id, -1)}>↑</button>
              <button className="btn-secondary btn-sm" onClick={() => moveField(f.id, 1)}>↓</button>
              <button className="btn-secondary btn-sm" onClick={() => removeField(f.id)}>✕</button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input className="input" placeholder="Description" value={f.description} onChange={(e) => updateField(f.id, { description: e.target.value })} />
              <input className="input" placeholder="Placeholder" value={f.placeholder} onChange={(e) => updateField(f.id, { placeholder: e.target.value })} />
              <input className="input" placeholder="Default value" value={f.defaultValue != null ? String(f.defaultValue) : ''} onChange={(e) => updateField(f.id, { defaultValue: e.target.value })} />
              {f.type === 'number' ? (
                <>
                  <input type="number" className="input" style={{ width: 90 }} placeholder="min" value={f.min ?? ''} onChange={(e) => updateField(f.id, { min: e.target.value === '' ? undefined : Number(e.target.value) })} />
                  <input type="number" className="input" style={{ width: 90 }} placeholder="max" value={f.max ?? ''} onChange={(e) => updateField(f.id, { max: e.target.value === '' ? undefined : Number(e.target.value) })} />
                </>
              ) : null}
            </div>
            {SELECTION_TYPES.includes(f.type) ? (
              <div className="space-y-1 rounded bg-white/5 p-2">
                <div className="flex items-center justify-between"><span className="text-xs font-semibold">Options</span><button className="btn-secondary btn-sm" onClick={() => addOption(f.id)}>+ option</button></div>
                {(f.options ?? []).map((o, oi) => (
                  <div key={oi} className="flex flex-wrap items-center gap-2">
                    <input className="input" placeholder="value" value={o.value} onChange={(e) => updateOption(f.id, oi, { value: e.target.value })} style={{ width: 130 }} />
                    <input className="input" placeholder="label" value={o.label} onChange={(e) => updateOption(f.id, oi, { label: e.target.value })} />
                    <input type="number" className="input" style={{ width: 60 }} value={o.order} onChange={(e) => updateOption(f.id, oi, { order: Number(e.target.value) || 0 })} />
                    <button className="btn-secondary btn-sm" onClick={() => removeOption(f.id, oi)}>✕</button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ))}
        {fields.length === 0 ? <p className="text-xs text-slate-400">No dynamic fields yet — creators only see the built-in fields.</p> : null}
      </div>

      {optionList('matchTypes', 'Game types (BR, CS, Lone Wolf, Craftland…)')}
      {optionList('maps', 'Maps (Bermuda, Purgatory, …)')}
      {optionList('gameModes', 'Game modes / participation')}

      <div className="mt-4">
        <button className="btn-primary" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save creator form configuration'}</button>
      </div>
    </AdminShell>
  );
}