'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';

interface FieldOption { value: string; label: string; order: number }
interface FieldDef {
  id: string;
  key: string;
  label: string;
  group?: string;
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
  minLength?: number;
  maxLength?: number;
  preventPast?: boolean;
  mapTo?: string;
  shared?: boolean;
}
interface OptionItem {
  id: string;
  label: string;
  enabled: boolean;
  order: number;
  registrationType?: 'individual' | 'team';
  players?: number;
}
type ConditionOperator = 'equals' | 'not_equals' | 'contains' | 'not_contains' | 'is_empty' | 'is_not_empty' | 'includes_any' | 'includes_all';
interface LeafCondition { field: string; operator: ConditionOperator; value?: string | number | boolean | string[] }
interface ConditionExpr { op: 'AND' | 'OR'; conditions: (ConditionExpr | LeafCondition)[] }
interface ConditionalRule {
  id?: string;
  name?: string;
  enabled?: boolean;
  when: ConditionExpr;
  actions: { type: 'show' | 'hide' | 'require' | 'optional' | 'enable' | 'disable'; targets: string[] }[];
}
interface Config {
  enabled: boolean;
  allowedTypes: string[];
  fields: Record<string, { enabled: boolean; required: boolean; label?: string; description?: string; placeholder?: string; defaultValue?: string | number | boolean | string[] }>;
  formFields?: FieldDef[];
  sharedFormFields?: FieldDef[];
  sharedFieldKeys?: string[];
  matchTypes?: OptionItem[];
  maps?: OptionItem[];
  gameModes?: OptionItem[];
  teamModes?: OptionItem[];
  allowedBannerMediaTypes?: ('image' | 'video')[];
  maxMediaSizeMb?: number;
  maxMatchesPerCreator?: number;
  conditionalRules?: ConditionalRule[];
  requireApproval: boolean;
}

const FIELD_TYPES = [
  'text', 'number', 'textarea', 'select', 'single_choice', 'multi_choice',
  'date', 'time', 'datetime', 'image_upload', 'video_upload', 'image_url', 'video_url', 'toggle',
];
const SELECTION_TYPES = ['select', 'single_choice', 'multi_choice'];

const labelFor = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const isLeafCondition = (condition: ConditionExpr | LeafCondition): condition is LeafCondition => 'field' in condition;

function firstLeafCondition(expr: ConditionExpr): LeafCondition | null {
  for (const condition of expr.conditions) {
    if (isLeafCondition(condition)) return condition;
    const leaf = firstLeafCondition(condition);
    if (leaf) return leaf;
  }
  return null;
}

function replaceFirstLeafCondition(expr: ConditionExpr, patch: Partial<LeafCondition>, replaced = { value: false }): ConditionExpr {
  return {
    ...expr,
    conditions: expr.conditions.map((condition) => {
      if (!replaced.value && isLeafCondition(condition)) {
        replaced.value = true;
        return { ...condition, ...patch };
      }
      if (!isLeafCondition(condition)) return replaceFirstLeafCondition(condition, patch, replaced);
      return condition;
    }),
  };
}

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
        sharedFormFields: data.config.sharedFormFields ?? [],
        sharedFieldKeys: data.config.sharedFieldKeys ?? [],
        matchTypes: data.config.matchTypes ?? [],
        maps: data.config.maps ?? [],
        gameModes: data.config.gameModes ?? [],
        teamModes: data.config.teamModes ?? [],
        allowedBannerMediaTypes: data.config.allowedBannerMediaTypes ?? ['image', 'video'],
        maxMediaSizeMb: data.config.maxMediaSizeMb ?? 25,
        maxMatchesPerCreator: data.config.maxMatchesPerCreator ?? 0,
        conditionalRules: data.config.conditionalRules ?? [],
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
          sharedFieldKeys: config.sharedFieldKeys ?? (config.sharedFormFields ?? []).map((field) => field.key),
          matchTypes: config.matchTypes ?? [],
          maps: config.maps ?? [],
          gameModes: config.gameModes ?? [],
          teamModes: config.teamModes ?? [],
          allowedBannerMediaTypes: config.allowedBannerMediaTypes ?? ['image', 'video'],
          maxMediaSizeMb: config.maxMediaSizeMb ?? 25,
          maxMatchesPerCreator: config.maxMatchesPerCreator ?? 0,
          allowedTypes: config.allowedTypes,
          fields: config.fields,
          conditionalRules: config.conditionalRules ?? [],
          enabled: config.enabled,
          requireApproval: config.requireApproval,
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
  const ruleFields = [...Object.keys(config.fields), ...(config.sharedFieldKeys ?? []), ...fields.map((field) => field.key)];
  const rules = config.conditionalRules ?? [];
  const setRules = (next: ConditionalRule[]) => setConfig({ ...config, conditionalRules: next });
  const addRule = () => {
    const source = ruleFields[0];
    const target = ruleFields[1] ?? source;
    if (!source || !target) return;
    setRules([...rules, {
      id: `rule_${Date.now().toString(36)}`,
      name: '',
      enabled: true,
      when: { op: 'AND', conditions: [{ field: source, operator: 'equals', value: '' }] },
      actions: [{ type: 'show', targets: [target] }],
    }]);
  };
  const updateRule = (index: number, patch: Partial<ConditionalRule>) =>
    setRules(rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule));
  const updateFirstAction = (index: number, patch: Partial<ConditionalRule['actions'][number]>) => {
    const rule = rules[index];
    if (!rule?.actions[0]) return;
    updateRule(index, { actions: rule.actions.map((item, i) => i === 0 ? { ...item, ...patch } : item) });
  };

  const optionList = (key: 'matchTypes' | 'maps' | 'gameModes' | 'teamModes', title: string) => {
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
            {key === 'teamModes' ? (
              <>
                <select className="input" value={o.registrationType ?? 'team'} onChange={(e) => setList(list.map((x, idx) => (idx === i ? { ...x, registrationType: e.target.value as 'individual' | 'team' } : x)))}>
                  <option value="individual">Individual</option><option value="team">Team</option>
                </select>
                <input type="number" min={1} max={20} className="input" style={{ width: 75 }} aria-label="Players per team" placeholder="Players" value={o.players ?? ''} onChange={(e) => setList(list.map((x, idx) => (idx === i ? { ...x, players: e.target.value ? Number(e.target.value) : undefined } : x)))} />
              </>
            ) : null}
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

      <div className="card mt-4 space-y-3">
        <h2 className="text-lg font-bold">Form and media settings</h2>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.enabled} onChange={(e) => setConfig({ ...config, enabled: e.target.checked })} />Allow creator match creation</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.requireApproval} onChange={(e) => setConfig({ ...config, requireApproval: e.target.checked })} />Require admin approval before publishing</label>
        <div>
          <p className="mb-2 text-sm font-semibold">Banner media types</p>
          {(['image', 'video'] as const).map((type) => (
            <label key={type} className="mr-4 inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={(config.allowedBannerMediaTypes ?? ['image', 'video']).includes(type)}
                onChange={(e) => {
                  const current = config.allowedBannerMediaTypes ?? ['image', 'video'];
                  const next = e.target.checked ? [...current, type] : current.filter((value) => value !== type);
                  if (next.length) setConfig({ ...config, allowedBannerMediaTypes: next });
                }}
              />
              {labelFor(type)}
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          Maximum upload size (MB)
          <input type="number" min={1} max={25} className="input" style={{ width: 90 }} value={config.maxMediaSizeMb ?? 25} onChange={(e) => setConfig({ ...config, maxMediaSizeMb: Number(e.target.value) || 1 })} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          Maximum matches per creator (0 = unlimited)
          <input type="number" min={0} max={10000} className="input" style={{ width: 110 }} value={config.maxMatchesPerCreator ?? 0} onChange={(e) => setConfig({ ...config, maxMatchesPerCreator: Number(e.target.value) || 0 })} />
        </label>
        <div className="space-y-2">
          <p className="text-sm font-semibold">Available match categories</p>
          {(config.allowedTypes ?? []).map((type, i) => (
            <div key={`${i}-${type}`} className="flex items-center gap-2">
              <input className="input" value={type} onChange={(e) => setConfig({ ...config, allowedTypes: config.allowedTypes.map((v, idx) => idx === i ? e.target.value : v) })} />
              <button className="btn-secondary btn-sm" onClick={() => setConfig({ ...config, allowedTypes: config.allowedTypes.filter((_, idx) => idx !== i) })}>Remove</button>
            </div>
          ))}
          <button className="btn-secondary btn-sm" onClick={() => setConfig({ ...config, allowedTypes: [...config.allowedTypes, 'custom'] })}>+ Add category</button>
        </div>
      </div>

      <div className="card mt-4 space-y-2">
        <h2 className="text-lg font-bold">Built-in creation fields</h2>
        {Object.entries(config.fields).map(([key, field]) => (
          <div key={key} className="flex flex-wrap items-center gap-3 border-b border-white/10 py-2">
            <span className="w-40 text-sm font-semibold">{labelFor(key)}</span>
            <input
              className="input"
              aria-label={`${key} label`}
              placeholder="Creator-facing label"
              value={field.label ?? ''}
              onChange={(e) => setConfig({ ...config, fields: { ...config.fields, [key]: { ...field, label: e.target.value } } })}
            />
            <input
              className="input"
              aria-label={`${key} description`}
              placeholder="Description"
              value={field.description ?? ''}
              onChange={(e) => setConfig({ ...config, fields: { ...config.fields, [key]: { ...field, description: e.target.value } } })}
            />
            <input
              className="input"
              aria-label={`${key} placeholder`}
              placeholder="Placeholder"
              value={field.placeholder ?? ''}
              onChange={(e) => setConfig({ ...config, fields: { ...config.fields, [key]: { ...field, placeholder: e.target.value } } })}
            />
            <input
              className="input"
              aria-label={`${key} default value`}
              placeholder="Default value"
              value={field.defaultValue != null ? String(field.defaultValue) : ''}
              onChange={(e) => setConfig({ ...config, fields: { ...config.fields, [key]: { ...field, defaultValue: e.target.value } } })}
            />
            <label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={field.enabled} onChange={(e) => setConfig({ ...config, fields: { ...config.fields, [key]: { ...field, enabled: e.target.checked } } })} />visible</label>
            <label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={field.required} onChange={(e) => setConfig({ ...config, fields: { ...config.fields, [key]: { ...field, required: e.target.checked } } })} />required</label>
          </div>
        ))}
      </div>

      <div className="card mt-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Conditional rules</h2>
          <button className="btn-secondary btn-sm" onClick={addRule}>+ Add rule</button>
        </div>
        <p className="text-xs text-slate-400">Apply show, hide, required, optional, enable, or disable actions when a field value matches.</p>
        {rules.map((rule, index) => {
          const condition = firstLeafCondition(rule.when);
          const action = rule.actions[0];
          return (
            <div key={rule.id ?? index} className="space-y-2 rounded border border-white/10 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input className="input" placeholder="Rule name" value={rule.name ?? ''} onChange={(e) => updateRule(index, { name: e.target.value })} />
                <label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={rule.enabled !== false} onChange={(e) => updateRule(index, { enabled: e.target.checked })} />enabled</label>
                <button className="btn-secondary btn-sm" onClick={() => setRules(rules.filter((_, i) => i !== index))}>Remove</button>
              </div>
              {condition && action ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select className="input" value={condition.field} onChange={(e) => updateRule(index, { when: replaceFirstLeafCondition(rule.when, { field: e.target.value }) })}>
                    {ruleFields.map((field) => <option key={field} value={field}>{field}</option>)}
                  </select>
                  <select className="input" value={condition.operator} onChange={(e) => updateRule(index, { when: replaceFirstLeafCondition(rule.when, { operator: e.target.value as ConditionOperator }) })}>
                    {['equals', 'not_equals', 'contains', 'not_contains', 'is_empty', 'is_not_empty', 'includes_any', 'includes_all'].map((operator) => <option key={operator} value={operator}>{labelFor(operator)}</option>)}
                  </select>
                  {condition.operator !== 'is_empty' && condition.operator !== 'is_not_empty' ? (
                    <input
                      className="input"
                      placeholder={condition.operator === 'includes_any' || condition.operator === 'includes_all' ? 'Match values (comma separated)' : 'Match value'}
                      value={condition.value == null ? '' : Array.isArray(condition.value) ? condition.value.join(', ') : String(condition.value)}
                      onChange={(e) => {
                        const value = condition.operator === 'includes_any' || condition.operator === 'includes_all'
                          ? e.target.value.split(',').map((item) => item.trim()).filter(Boolean)
                          : e.target.value;
                        updateRule(index, { when: replaceFirstLeafCondition(rule.when, { value }) });
                      }}
                    />
                  ) : null}
                  <span className="text-xs text-slate-400">then</span>
                  <select className="input" value={action.type} onChange={(e) => updateFirstAction(index, { type: e.target.value as typeof action.type })}>
                    {['show', 'hide', 'require', 'optional', 'enable', 'disable'].map((type) => <option key={type} value={type}>{labelFor(type)}</option>)}
                  </select>
                  <select className="input" value={action.targets[0] ?? ''} onChange={(e) => updateFirstAction(index, { targets: [e.target.value] })}>
                    {ruleFields.map((field) => <option key={field} value={field}>{field}</option>)}
                  </select>
                </div>
              ) : <p className="text-xs text-amber-300">This rule has no editable condition or action.</p>}
            </div>
          );
        })}
        {rules.length === 0 ? <p className="text-xs text-slate-400">No conditional rules.</p> : null}
      </div>

      <div className="card mt-4 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Dynamic fields ({fields.length})</h2>
          <button className="btn-primary btn-sm" onClick={addField}>+ Add field</button>
        </div>
        {(config.sharedFormFields ?? []).length > 0 ? (
          <p className="text-xs text-slate-400">
            {(config.sharedFormFields ?? []).length} shared field(s) also appear here from Match Management → Field Definitions. Edit those shared fields there; they use the same stored values and versioning as admin matches.
          </p>
        ) : null}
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
              <input className="input" placeholder="Group / section (optional)" value={f.group ?? ''} onChange={(e) => updateField(f.id, { group: e.target.value || undefined })} />
              <input className="input" placeholder="Description" value={f.description} onChange={(e) => updateField(f.id, { description: e.target.value })} />
              <input className="input" placeholder="Placeholder" value={f.placeholder} onChange={(e) => updateField(f.id, { placeholder: e.target.value })} />
              {f.type === 'toggle' ? (
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={f.defaultValue === true} onChange={(e) => updateField(f.id, { defaultValue: e.target.checked })} />default on</label>
              ) : f.type === 'number' ? (
                <input type="number" className="input" placeholder="Default value" value={typeof f.defaultValue === 'number' ? f.defaultValue : ''} onChange={(e) => updateField(f.id, { defaultValue: e.target.value === '' ? undefined : Number(e.target.value) })} />
              ) : f.type === 'select' || f.type === 'single_choice' ? (
                <select className="input" aria-label="Default value" value={typeof f.defaultValue === 'string' ? f.defaultValue : ''} onChange={(e) => updateField(f.id, { defaultValue: e.target.value || undefined })}>
                  <option value="">No default</option>
                  {f.options.map((option) => <option key={option.value} value={option.value}>{option.label || option.value}</option>)}
                </select>
              ) : f.type === 'multi_choice' ? (
                <input className="input" placeholder="Default values (comma separated)" value={Array.isArray(f.defaultValue) ? f.defaultValue.join(', ') : ''} onChange={(e) => updateField(f.id, { defaultValue: e.target.value.split(',').map((item) => item.trim()).filter(Boolean) })} />
              ) : (
                <input className="input" placeholder="Default value" value={typeof f.defaultValue === 'string' ? f.defaultValue : ''} onChange={(e) => updateField(f.id, { defaultValue: e.target.value || undefined })} />
              )}
              {f.type === 'number' ? (
                <>
                  <input type="number" className="input" style={{ width: 90 }} placeholder="min" value={f.min ?? ''} onChange={(e) => updateField(f.id, { min: e.target.value === '' ? undefined : Number(e.target.value) })} />
                  <input type="number" className="input" style={{ width: 90 }} placeholder="max" value={f.max ?? ''} onChange={(e) => updateField(f.id, { max: e.target.value === '' ? undefined : Number(e.target.value) })} />
                </>
              ) : null}
              {f.type === 'text' || f.type === 'textarea' ? (
                <>
                  <input type="number" min={0} className="input" style={{ width: 110 }} placeholder="Min length" value={f.minLength ?? ''} onChange={(e) => updateField(f.id, { minLength: e.target.value === '' ? undefined : Number(e.target.value) })} />
                  <input type="number" min={1} max={4000} className="input" style={{ width: 110 }} placeholder="Max length" value={f.maxLength ?? ''} onChange={(e) => updateField(f.id, { maxLength: e.target.value === '' ? undefined : Number(e.target.value) })} />
                </>
              ) : null}
              {f.type === 'date' || f.type === 'datetime' ? (
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={f.preventPast ?? false} onChange={(e) => updateField(f.id, { preventPast: e.target.checked })} />prevent past</label>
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
      {optionList('gameModes', 'Game modes')}
      {optionList('teamModes', 'Participation modes (solo / duo / squad and custom)')}

      <div className="mt-4">
        <button className="btn-primary" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save creator form configuration'}</button>
      </div>
    </AdminShell>
  );
}