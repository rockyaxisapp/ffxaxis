'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { Notice, PageHeader } from '@/lib/components';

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
interface MatchOptionCatalog {
  key: string;
  label: string;
  type: 'single' | 'multi';
  options: { value: string; label: string }[];
  allowCustom: boolean;
  allowYesNo: boolean;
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
  fields: Record<string, { enabled: boolean; required: boolean; label?: string; description?: string; placeholder?: string; defaultValue?: string | number | boolean | string[] }>;
  formFields?: FieldDef[];
  sharedFormFields?: FieldDef[];
  sharedFieldKeys?: string[];
  matchTypes?: OptionItem[];
  maps?: OptionItem[];
  gameModes?: OptionItem[];
  teamModes?: OptionItem[];
  maxPlayerOptions?: number[];
  matchSettings?: string[];
  matchOptionCatalogs?: MatchOptionCatalog[];
  allowedBannerMediaTypes?: ('image' | 'video')[];
  maxMediaSizeMb?: number;
  conditionalRules?: ConditionalRule[];
}

const FIELD_TYPES = [
  'text', 'number', 'textarea', 'select', 'single_choice', 'multi_choice',
  'date', 'time', 'datetime', 'image_upload', 'video_upload', 'image_url', 'video_url', 'toggle',
];
const SELECTION_TYPES = ['select', 'single_choice', 'multi_choice'];
type BuilderSection = 'fields' | 'settings';
const BUILDER_SECTIONS: { id: BuilderSection; label: string; description: string }[] = [
  { id: 'fields', label: 'Form fields & choices', description: 'Set up the creator form, game mode, maps, and team choices together.' },
  { id: 'settings', label: 'Media & advanced', description: 'Set banner uploads and optional conditional rules.' },
];
const STANDARD_FIELD_GROUPS = [
  { title: 'Match basics', keys: ['title', 'description', 'coverImageUrl'] },
  { title: 'Game setup', keys: ['competitionType', 'matchType', 'map', 'teamMode'] },
  { title: 'Players and schedule', keys: ['maxPlayers', 'maxTeams', 'matchDate', 'startTime', 'endTime', 'timezone', 'registrationClosesAt'] },
  { title: 'Rules and messages', keys: ['rulesText', 'announcement'] },
];
const MATCH_TYPE_PRESETS: OptionItem[] = [
  { id: 'battle_royale', label: 'Battle Royale (BR)', enabled: true, order: 0 },
  { id: 'clash_squad', label: 'Clash Squad (CS)', enabled: true, order: 1 },
  { id: 'lone_wolf', label: 'Lone Wolf', enabled: true, order: 2 },
  { id: 'craftland', label: 'Craftland', enabled: true, order: 3 },
  { id: 'custom', label: 'Custom', enabled: true, order: 4 },
];
const FIELD_PRESETS = [
  {
    key: 'entry_type',
    label: 'Entry type',
    description: 'Free, Paid, Giveaway',
    options: [
      { value: 'free_entry', label: 'Free Entry', order: 0 },
      { value: 'paid_entry', label: 'Paid Entry', order: 1 },
      { value: 'giveaway', label: 'Giveaway', order: 2 },
    ],
  },
  {
    key: 'participation',
    label: 'Participation',
    description: 'Solo, Duo, Squad',
    options: [
      { value: 'solo', label: 'Solo', order: 0 },
      { value: 'duo', label: 'Duo', order: 1 },
      { value: 'squad', label: 'Squad', order: 2 },
    ],
  },
  {
    key: 'yes_no',
    label: 'Yes / No',
    description: 'Two-choice answer',
    options: [
      { value: 'yes', label: 'Yes', order: 0 },
      { value: 'no', label: 'No', order: 1 },
    ],
  },
];

const labelFor = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const optionValueForLabel = (label: string, fallback: string) =>
  label.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || fallback;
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

export function CreatorMatchFormBuilderPanel() {
  const [config, setConfig] = useState<Config | null>(null);
  const [section, setSection] = useState<BuilderSection>('fields');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await apiRequest<{ config: Config }>('/api/admin/creator-matches/config');
      const options = data.config.matchTypes ?? data.config.gameModes ?? [];
      const matchTypes = options.some((option) => option.id === 'custom')
        ? options
        : [...options, { id: 'custom', label: 'Custom', enabled: true, order: options.length }];
      const mergeBuiltInAliases = (
        primary: Config['fields'][string] | undefined,
        alias: Config['fields'][string] | undefined,
      ) => {
        const preferred = primary ?? alias ?? { enabled: true, required: false };
        const fallback = alias ?? preferred;
        return {
          ...fallback,
          ...preferred,
          enabled: (primary?.enabled ?? false) || (alias?.enabled ?? false),
          required: (primary?.enabled !== false && primary?.required === true) ||
            (alias?.enabled !== false && alias?.required === true),
        };
      };
      const gameModeField = mergeBuiltInAliases(data.config.fields.matchType, data.config.fields.gameMode);
      const teamModeField = mergeBuiltInAliases(data.config.fields.teamMode, data.config.fields.registrationType);
      setConfig({
        ...data.config,
        fields: {
          ...data.config.fields,
          matchType: gameModeField,
          gameMode: gameModeField,
          teamMode: teamModeField,
          registrationType: teamModeField,
        },
        formFields: data.config.formFields ?? [],
        sharedFormFields: data.config.sharedFormFields ?? [],
        sharedFieldKeys: data.config.sharedFieldKeys ?? [],
        matchTypes,
        maps: data.config.maps ?? [],
        gameModes: matchTypes,
        teamModes: data.config.teamModes ?? [],
        maxPlayerOptions: data.config.maxPlayerOptions ?? [20, 32, 48],
        matchSettings: data.config.matchSettings ?? [],
        matchOptionCatalogs: data.config.matchOptionCatalogs ?? [],
        allowedBannerMediaTypes: data.config.allowedBannerMediaTypes ?? ['image', 'video'],
        maxMediaSizeMb: data.config.maxMediaSizeMb ?? 25,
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
          gameModes: config.matchTypes ?? [],
          teamModes: config.teamModes ?? [],
          maxPlayerOptions: config.maxPlayerOptions ?? [20, 32, 48],
          matchSettings: config.matchSettings ?? [],
          allowedBannerMediaTypes: config.allowedBannerMediaTypes ?? ['image', 'video'],
          maxMediaSizeMb: config.maxMediaSizeMb ?? 25,
          fields: config.fields,
          conditionalRules: config.conditionalRules ?? [],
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
      <>
        <PageHeader title="Build the creator form" subtitle="Configure the form creators will fill in." />
        {error ? <Notice kind="error">{error}</Notice> : null}
        <p className="mt-4 text-slate-400">{error ? '' : 'Loading…'}</p>
      </>
    );
  }

  const fields = config.formFields ?? [];
  const standardFieldKeys = new Set([...STANDARD_FIELD_GROUPS.flatMap((group) => group.keys), 'gameMode', 'registrationType']);
  const otherStandardFields = Object.entries(config.fields).filter(([key]) => !standardFieldKeys.has(key));
  const updateBuiltInField = (key: string, patch: Partial<Config['fields'][string]>) => {
    const current = config.fields[key] ?? config.fields.matchType ?? config.fields.gameMode ?? config.fields.teamMode ?? config.fields.registrationType;
    if (!current) return;
    const updated = { ...current, ...patch };
    const fields = { ...config.fields, [key]: updated };
    if (key === 'matchType' || key === 'gameMode') {
      fields.matchType = updated;
      fields.gameMode = updated;
    }
    if (key === 'teamMode' || key === 'registrationType') {
      fields.teamMode = updated;
      fields.registrationType = updated;
    }
    setConfig({ ...config, fields });
  };
  const renderStandardField = ([key, field]: [string, Config['fields'][string]]) => (
    <div key={key} className="rounded-lg border border-border p-3">
      <div className="grid items-center gap-3 sm:grid-cols-[minmax(120px,0.7fr)_minmax(180px,1.3fr)_auto_auto]">
        <span className="text-sm font-semibold">{key === 'matchType' ? 'Game mode' : key === 'competitionType' ? 'Match category' : labelFor(key)}</span>
        <input
          className="input"
          aria-label={`${key} label`}
          placeholder="Label shown to creators"
          value={field.label ?? ''}
          onChange={(e) => updateBuiltInField(key, { label: e.target.value })}
        />
        <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={field.enabled} onChange={(e) => updateBuiltInField(key, { enabled: e.target.checked })} />Show</label>
        <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={field.required} onChange={(e) => updateBuiltInField(key, { required: e.target.checked })} />Required</label>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-slate-400">Optional help text and defaults</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input className="input" aria-label={`${key} description`} placeholder="Help text" value={field.description ?? ''} onChange={(e) => updateBuiltInField(key, { description: e.target.value })} />
          <input className="input" aria-label={`${key} placeholder`} placeholder="Placeholder text" value={field.placeholder ?? ''} onChange={(e) => updateBuiltInField(key, { placeholder: e.target.value })} />
          <input className="input" aria-label={`${key} default value`} placeholder="Default value (optional)" value={field.defaultValue != null ? String(field.defaultValue) : ''} onChange={(e) => updateBuiltInField(key, { defaultValue: e.target.value })} />
        </div>
      </details>
    </div>
  );
  const setFields = (next: FieldDef[]) => setConfig({ ...config, formFields: next });
  const addFieldPreset = (preset: (typeof FIELD_PRESETS)[number]) => {
    if (fields.some((field) => field.key === preset.key)) {
      setNotice(`${preset.label} preset is already in the form. Edit its field below.`);
      return;
    }
    const id = `f_${Date.now().toString(36)}`;
    setFields([
      ...fields,
      {
        id,
        key: preset.key,
        label: preset.label,
        description: '',
        placeholder: '',
        type: 'select',
        required: false,
        enabled: true,
        order: fields.length,
        options: preset.options.map((option) => ({ ...option })),
      },
    ]);
    setError(null);
    setNotice(`${preset.label} preset added. Save form settings to apply it.`);
  };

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
  const addOption = (id: string) => {
    const options = fields.find((field) => field.id === id)?.options ?? [];
    updateField(id, { options: [...options, { value: '', label: '', order: options.length }] });
  };
  const updateOption = (id: string, oi: number, patch: Partial<FieldOption>) => {
    const options = (fields.find((field) => field.id === id)?.options ?? []).slice().sort((a, b) => a.order - b.order);
    updateField(id, {
      options: options.map((option, index) => {
        if (index !== oi) return option;
        const next = { ...option, ...patch };
        if ('label' in patch && !option.value) next.value = optionValueForLabel(String(patch.label ?? ''), `choice_${oi + 1}`);
        return next;
      }),
    });
  };
  const moveOption = (id: string, index: number, direction: -1 | 1) => {
    const options = (fields.find((field) => field.id === id)?.options ?? []).slice().sort((a, b) => a.order - b.order);
    const target = index + direction;
    if (target < 0 || target >= options.length) return;
    [options[index], options[target]] = [options[target]!, options[index]!];
    updateField(id, { options: options.map((option, order) => ({ ...option, order })) });
  };
  const removeOption = (id: string, oi: number) => {
    const options = (fields.find((field) => field.id === id)?.options ?? []).slice().sort((a, b) => a.order - b.order);
    updateField(id, { options: options.filter((_, index) => index !== oi).map((option, order) => ({ ...option, order })) });
  };
  const ruleFields = [...Object.keys(config.fields), ...(config.sharedFieldKeys ?? []), ...fields.map((field) => field.key)];
  const rules = config.conditionalRules ?? [];
  const creatorSettingCatalogs = (config.matchOptionCatalogs ?? [])
    .filter((catalog) => !['gameMode', 'maps', 'team.mode'].includes(catalog.key));
  const teamSettingPresets = [
    { key: 'team.players', label: 'Players per team' },
    { key: 'team.minLevel', label: 'Minimum player level' },
    { key: 'team.spectators', label: 'Spectator slots' },
  ];
  const settingGroups = [
    { title: 'Team configuration', items: [...teamSettingPresets, ...creatorSettingCatalogs.filter((catalog) => catalog.key.startsWith('team.')).map(({ key, label }) => ({ key, label }))] },
    { title: 'Gameplay attributes', items: creatorSettingCatalogs.filter((catalog) => catalog.key.startsWith('gameplay.')).map(({ key, label }) => ({ key, label })) },
    { title: 'Gameplay rules', items: creatorSettingCatalogs.filter((catalog) => catalog.key.startsWith('rules.')).map(({ key, label }) => ({ key, label })) },
    { title: 'Skills, voice & environment', items: creatorSettingCatalogs.filter((catalog) => ['characterSkills', 'voice', 'environment'].includes(catalog.key)).map(({ key, label }) => ({ key, label })) },
    { title: 'Event gameplay', items: creatorSettingCatalogs.filter((catalog) => catalog.key.startsWith('event.')).map(({ key, label }) => ({ key, label })) },
  ];
  const enabledMatchSettings = new Set(config.matchSettings ?? []);
  const toggleMatchSetting = (key: string, enabled: boolean) => {
    const next = new Set(config.matchSettings ?? []);
    if (enabled) next.add(key);
    else next.delete(key);
    setConfig({ ...config, matchSettings: [...next] });
  };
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

  const optionList = (key: 'matchTypes' | 'maps' | 'teamModes', title: string) => {
    const list = (config[key] ?? []).slice().sort((a, b) => a.order - b.order);
    const setList = (next: OptionItem[]) => setConfig({
      ...config,
      [key]: next,
      ...(key === 'matchTypes' ? { gameModes: next } : {}),
    });
    const updateOptionItem = (index: number, patch: Partial<OptionItem>) =>
      setList(list.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
    const moveOption = (index: number, direction: -1 | 1) => {
      const next = list.slice().sort((a, b) => a.order - b.order);
      const target = index + direction;
      if (target < 0 || target >= next.length) return;
      [next[index], next[target]] = [next[target]!, next[index]!];
      setList(next.map((item, order) => ({ ...item, order })));
    };
    const addCommonMatchTypes = () => {
      const missing = MATCH_TYPE_PRESETS.filter((preset) =>
        !list.some((item) => item.id === preset.id || item.label.toLowerCase() === preset.label.toLowerCase()),
      );
      if (!missing.length) {
        setNotice('All common match types are already available.');
        return;
      }
      const startOrder = Math.max(-1, ...list.map((item) => item.order)) + 1;
      setList([...list, ...missing.map((item, index) => ({ ...item, order: startOrder + index }))]);
      setNotice('Common Free Fire match types added. Save form settings to keep them.');
    };
    return (
      <div className="card space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="text-xs text-slate-400">Only enabled choices appear in the creator form.</p>
          </div>
          <button className="btn-secondary btn-sm" onClick={() => setList([...list, { id: `opt_${Date.now().toString(36)}`, label: 'New option', enabled: true, order: list.length }])}>+ Add choice</button>
        </div>
        {key === 'matchTypes' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-raised p-3">
            <p className="text-xs text-slate-300">Quick preset: Battle Royale, Clash Squad, Lone Wolf, Craftland, and Custom.</p>
            <button className="btn-secondary btn-sm" onClick={addCommonMatchTypes}>Add common match types</button>
          </div>
        ) : null}
        {list.map((o, i) => (
          <div key={o.id} className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
            <input className="input flex-1" aria-label={`${title} choice label`} placeholder="Name creators will see" value={o.label} onChange={(e) => updateOptionItem(i, { label: e.target.value })} />
            <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={o.enabled} onChange={(e) => updateOptionItem(i, { enabled: e.target.checked })} />Show to creators</label>
            {key === 'teamModes' ? (
              <>
                <select className="input" aria-label="Participation type" value={o.registrationType ?? 'team'} onChange={(e) => updateOptionItem(i, { registrationType: e.target.value as 'individual' | 'team' })}>
                  <option value="individual">Individual</option><option value="team">Team</option>
                </select>
                <input type="number" min={1} max={20} className="input w-28" aria-label="Players per team" placeholder="Players/team" value={o.players ?? ''} onChange={(e) => updateOptionItem(i, { players: e.target.value ? Number(e.target.value) : undefined })} />
              </>
            ) : null}
            <button className="btn-secondary btn-sm" aria-label="Move choice up" title="Move up" onClick={() => moveOption(i, -1)}>↑</button>
            <button className="btn-secondary btn-sm" aria-label="Move choice down" title="Move down" onClick={() => moveOption(i, 1)}>↓</button>
            {o.id !== 'custom' ? <button className="btn-secondary btn-sm" onClick={() => setList(list.filter((_, idx) => idx !== i))}>Remove</button> : null}
            </div>
            {o.id !== 'custom' ? (
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-slate-400">Advanced: internal value</summary>
                <input className="input mt-2 max-w-sm" aria-label={`${title} internal value`} placeholder="Internal value (leave unchanged unless needed)" value={o.id} onChange={(e) => updateOptionItem(i, { id: e.target.value })} />
              </details>
            ) : null}
          </div>
        ))}
        {list.length === 0 ? <p className="text-xs text-slate-400">No options.</p> : null}
      </div>
    );
  };

  return (
    <>
      <PageHeader title="Build the creator form" subtitle="Set the creator-facing fields, game options, media choices, and rules." action={<button className="btn-secondary" onClick={() => void load()}>Refresh</button>} />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {BUILDER_SECTIONS.map((item) => (
          <button
            key={item.id}
            className={`rounded-lg border p-3 text-left transition ${section === item.id ? 'border-primary bg-primary/10' : 'border-border bg-raised hover:border-primary'}`}
            onClick={() => setSection(item.id)}
            aria-current={section === item.id ? 'step' : undefined}
          >
            <span className={`block text-sm font-bold ${section === item.id ? 'text-primaryBright' : 'text-slate-200'}`}>{item.label}</span>
            <span className="mt-1 block text-xs text-slate-400">{item.description}</span>
          </button>
        ))}
      </div>

      {section === 'settings' ? (
      <>
      <div className="card mt-4 space-y-3">
        <h2 className="text-lg font-bold">Banner media settings</h2>
        <p className="text-xs text-slate-400">Control which banner media creators may use and the maximum upload size.</p>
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
      </div>
      <details className="card mt-4">
        <summary className="cursor-pointer font-bold">Advanced: conditional form rules ({rules.length})</summary>
        <p className="mt-2 text-xs text-slate-400">Use this only when one answer should change which other fields appear or become required.</p>
        <div className="mt-3 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">Conditional rules</h2>
            <button className="btn-secondary btn-sm" onClick={addRule}>+ Add rule</button>
          </div>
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
          {rules.length === 0 ? <p className="text-xs text-slate-400">No conditional rules. Most forms do not need them.</p> : null}
        </div>
      </details>
      </>
      ) : null}

      {section === 'fields' ? (
      <>
      <div className="card mt-4 space-y-3">
        <div>
          <h2 className="text-lg font-bold">Admin match settings creators can use</h2>
          <p className="text-xs text-slate-400">These are the same game settings used by Admin Match creation. Turn off anything you want to keep admin-only.</p>
        </div>
        {settingGroups.filter((group) => group.items.length > 0).map((group) => (
          <details key={group.title} className="rounded-lg border border-border p-3">
            <summary className="cursor-pointer font-semibold">{group.title} ({group.items.filter((item) => enabledMatchSettings.has(item.key)).length} enabled)</summary>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {group.items.map((item) => (
                <label key={item.key} className="flex items-center gap-2 rounded border border-border bg-raised p-2 text-sm">
                  <input type="checkbox" checked={enabledMatchSettings.has(item.key)} onChange={(event) => toggleMatchSetting(item.key, event.target.checked)} />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </details>
        ))}
      </div>
      <div className="card mt-4 space-y-3">
        <div>
          <h2 className="text-lg font-bold">Standard fields</h2>
          <p className="text-xs text-slate-400">Start with Match basics. Turn fields on or off, mark required fields, and choose the label creators see.</p>
        </div>
        {STANDARD_FIELD_GROUPS.map((group, index) => {
          const groupFields = group.keys.flatMap((key) => {
            const field = key === 'matchType' ? config.fields.matchType ?? config.fields.gameMode : config.fields[key];
            return field ? [[key, field] as [string, Config['fields'][string]]] : [];
          });
          if (!groupFields.length) return null;
          return (
            <details key={group.title} open={index === 0 || group.title === 'Game setup' || group.title === 'Players and schedule'} className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer font-semibold">{group.title} ({groupFields.length})</summary>
              <div className="mt-3 space-y-2">{groupFields.map(renderStandardField)}</div>
              {group.title === 'Game setup' ? (
                <div className="mt-4 space-y-3 border-t border-border pt-4">
                  <h3 className="text-sm font-semibold">Choices creators can select</h3>
                  {optionList('matchTypes', 'Game modes')}
                  {optionList('maps', 'Maps')}
                  {optionList('teamModes', 'Participation (Solo / Duo / Squad)')}
                </div>
              ) : null}
          {group.title === 'Players and schedule' ? (
            <div className="mt-4 rounded-lg border border-border bg-raised p-3">
              <h3 className="text-sm font-semibold">Max player presets (Solo)</h3>
              <p className="mt-1 text-xs text-slate-400">Creators choose one of these limits instead of typing a number. Duo and Squad matches use the Max teams field.</p>
              <div className="mt-3 space-y-2">
                {(config.maxPlayerOptions ?? [20, 32, 48]).map((value, optionIndex) => (
                  <div key={`${value}-${optionIndex}`} className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      className="input max-w-40"
                      aria-label={`Max player choice ${optionIndex + 1}`}
                      value={value}
                      onChange={(e) => {
                        const nextValue = Number(e.target.value);
                        if (!Number.isInteger(nextValue) || nextValue < 1 || nextValue > 10000) return;
                        const options = config.maxPlayerOptions ?? [20, 32, 48];
                        if (options.some((item, index) => index !== optionIndex && item === nextValue)) {
                          setError('Max player choices must be unique.');
                          return;
                        }
                        setError(null);
                        setConfig({ ...config, maxPlayerOptions: options.map((item, index) => index === optionIndex ? nextValue : item) });
                      }}
                    />
                    <button className="btn-secondary btn-sm" aria-label="Remove max player choice" disabled={(config.maxPlayerOptions ?? [20, 32, 48]).length <= 1} onClick={() => setConfig({ ...config, maxPlayerOptions: (config.maxPlayerOptions ?? [20, 32, 48]).filter((_, index) => index !== optionIndex) })}>Remove</button>
                  </div>
                ))}
                <button
                  className="btn-secondary btn-sm"
                  disabled={(config.maxPlayerOptions ?? [20, 32, 48]).length >= 30 || Math.max(0, ...(config.maxPlayerOptions ?? [20, 32, 48])) >= 10000}
                  onClick={() => {
                    const options = config.maxPlayerOptions ?? [20, 32, 48];
                    const nextValue = Math.max(0, ...options) + 1;
                    if (nextValue <= 10000) setConfig({ ...config, maxPlayerOptions: [...options, nextValue] });
                  }}
                >
                  + Add max player choice
                </button>
              </div>
            </div>
          ) : null}
            </details>
          );
        })}
        {otherStandardFields.length ? (
          <details className="rounded-lg border border-border p-3">
            <summary className="cursor-pointer font-semibold">Other standard fields ({otherStandardFields.length})</summary>
            <div className="mt-3 space-y-2">{otherStandardFields.map(renderStandardField)}</div>
          </details>
        ) : null}
      </div>

      <div className="card mt-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">Extra custom fields ({fields.length})</h2>
            <p className="text-xs text-slate-400">Most forms only need standard fields. Add a custom field only when you need something extra.</p>
          </div>
          <button className="btn-primary btn-sm" onClick={addField}>+ Add custom field</button>
        </div>
        {(config.sharedFormFields ?? []).length > 0 ? (
          <p className="text-xs text-slate-400">
            {(config.sharedFormFields ?? []).length} shared field(s) also appear here from Match Management → Field Definitions. Edit those shared fields there; they use the same stored values and versioning as admin matches.
          </p>
        ) : null}
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
          <h3 className="text-sm font-bold text-primaryBright">Quick field presets</h3>
          <p className="mt-1 text-xs text-slate-400">Add a ready-made dropdown instead of entering each choice yourself. Edit or remove it below.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {FIELD_PRESETS.map((preset) => {
              const added = fields.some((field) => field.key === preset.key);
              return (
                <button
                  key={preset.key}
                  className="rounded-lg border border-border bg-raised p-3 text-left hover:border-primary disabled:cursor-default disabled:opacity-70"
                  disabled={added}
                  onClick={() => addFieldPreset(preset)}
                >
                  <span className="block text-sm font-semibold">{added ? `Added: ${preset.label}` : `+ ${preset.label}`}</span>
                  <span className="mt-1 block text-xs text-slate-400">{preset.description}</span>
                </button>
              );
            })}
          </div>
        </div>
        {fields.slice().sort((a, b) => a.order - b.order).map((f) => (
          <div key={f.id} className="rounded-lg border border-border p-3">
            <div className="grid items-center gap-2 sm:grid-cols-[minmax(150px,1fr)_minmax(150px,0.8fr)_auto_auto_auto]">
              <input className="input" aria-label="Custom field label" placeholder="What should creators enter?" value={f.label} onChange={(e) => updateField(f.id, { label: e.target.value })} />
              <select className="input" aria-label="Custom field type" value={f.type} onChange={(e) => updateField(f.id, { type: e.target.value })}>
                {FIELD_TYPES.map((t) => <option key={t} value={t}>{labelFor(t)}</option>)}
              </select>
              <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={f.enabled} onChange={(e) => updateField(f.id, { enabled: e.target.checked })} />Show</label>
              <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={f.required} onChange={(e) => updateField(f.id, { required: e.target.checked })} />Required</label>
              <div className="flex items-center gap-1">
                <button className="btn-secondary btn-sm" aria-label="Move field up" title="Move up" onClick={() => moveField(f.id, -1)}>↑</button>
                <button className="btn-secondary btn-sm" aria-label="Move field down" title="Move down" onClick={() => moveField(f.id, 1)}>↓</button>
                <button className="btn-secondary btn-sm" onClick={() => removeField(f.id)}>Remove</button>
              </div>
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-slate-400">
                {SELECTION_TYPES.includes(f.type) ? `Edit choices (${f.options.length}) and optional settings` : 'Optional details and validation'}
              </summary>
              <div className="mt-2 space-y-2">
              <input className="input" aria-label="Internal field key" placeholder="Internal key (leave unchanged unless needed)" value={f.key} onChange={(e) => updateField(f.id, { key: e.target.value })} />
              <div className="flex flex-wrap gap-2">
              <input className="input" placeholder="Group / section (optional)" value={f.group ?? ''} onChange={(e) => updateField(f.id, { group: e.target.value || undefined })} />
              <input className="input" placeholder="Help text" value={f.description} onChange={(e) => updateField(f.id, { description: e.target.value })} />
              <input className="input" placeholder="Placeholder text" value={f.placeholder} onChange={(e) => updateField(f.id, { placeholder: e.target.value })} />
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
              <div className="mt-2 rounded bg-white/5 p-2">
                <div className="flex items-center justify-between"><span className="text-xs font-semibold">Choices shown to creators</span><button className="btn-secondary btn-sm" onClick={() => addOption(f.id)}>+ Add choice</button></div>
                {(f.options ?? []).slice().sort((a, b) => a.order - b.order).map((o, oi) => (
                  <div key={oi} className="flex flex-wrap items-center gap-2">
                    <input className="input" aria-label="Choice label" placeholder="Choice shown to creators" value={o.label} onChange={(e) => updateOption(f.id, oi, { label: e.target.value })} />
                    <input className="input max-w-48" aria-label="Choice value" placeholder="Stored value" value={o.value} onChange={(e) => updateOption(f.id, oi, { value: e.target.value })} />
                    <button className="btn-secondary btn-sm" aria-label="Move choice up" title="Move up" onClick={() => moveOption(f.id, oi, -1)}>↑</button>
                    <button className="btn-secondary btn-sm" aria-label="Move choice down" title="Move down" onClick={() => moveOption(f.id, oi, 1)}>↓</button>
                    <button className="btn-secondary btn-sm" onClick={() => removeOption(f.id, oi)}>Remove</button>
                  </div>
                ))}
              </div>
            ) : null}
              </div>
            </details>
          </div>
        ))}
        {fields.length === 0 ? <p className="text-xs text-slate-400">No dynamic fields yet — creators only see the built-in fields.</p> : null}
      </div>
      </>
      ) : null}

      <div className="mt-4">
        <p className="mb-2 text-xs text-slate-400">Saved changes update the form for new creator matches. Existing matches keep their saved information.</p>
        <button className="btn-primary" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save form settings'}</button>
      </div>
    </>
  );
}