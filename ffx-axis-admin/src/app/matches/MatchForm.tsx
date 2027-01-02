'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { fetchEsportsCategories } from '@/lib/esports-api';
import type { EsportsCategory } from '@/lib/types';
import { PLATFORMS, catalogOptions, type MatchConfigData, type MatchDefinitions, type MatchFieldDefinition, type MatchFormState, type MatchOptionCatalog } from './match-form';
import type { AdminMatch, MatchCategory } from '@/lib/match-api';
import { uploadMatchAdminMedia } from '@/lib/match-api';

export function Section({ title, subtitle, children, defaultOpen = false }: { title: string; subtitle?: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-border bg-raised">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
      >
        <span>
          <span className="text-sm font-bold text-white">{title}</span>
          {subtitle ? <span className="ml-2 text-xs text-slate-400">{subtitle}</span> : null}
        </span>
        <span className="text-slate-400">{open ? '▾' : '▸'}</span>
      </button>
      {open ? <div className="space-y-3 border-t border-border p-4">{children}</div> : null}
    </div>
  );
}

function Field({ label, hint, children }: { label: ReactNode; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label">
        {label}
        {hint ? <span className="ml-1 normal-case text-slate-500">({hint})</span> : null}
      </label>
      {children}
    </div>
  );
}

/** yes/no/custom choice editor: presets + optional custom value; blank = not set. */
function ChoiceEditor({
  value,
  onChange,
  options,
  allowCustom = true,
}: {
  value: { kind: 'preset' | 'custom'; value: string } | null;
  onChange: (next: { kind: 'preset' | 'custom'; value: string } | null) => void;
  options: { value: string; label: string }[];
  allowCustom?: boolean;
}) {
  const isCustom = value?.kind === 'custom';
  const presetValue = value && value.kind === 'preset' ? value.value : '';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        className="input w-40"
        value={presetValue}
        onChange={(e) => {
          if (!e.target.value) onChange(null);
          else onChange({ kind: 'preset', value: e.target.value });
        }}
      >
        <option value="">— Not set —</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {allowCustom ? (
        <>
          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={isCustom}
              onChange={(e) => {
                if (e.target.checked) onChange({ kind: 'custom', value: value?.value ?? '' });
                else onChange(null);
              }}
            />
            Custom
          </label>
          {isCustom ? (
            <input
              className="input flex-1"
              value={value?.value ?? ''}
              onChange={(e) => onChange({ kind: 'custom', value: e.target.value })}
              placeholder="Custom value"
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function configChoice(value: { kind: 'preset' | 'custom'; value: string } | null | undefined) {
  return value ?? null;
}

export function MatchForm({
  form,
  setForm,
  catalogs,
  definitions,
  categories,
  match,
}: {
  form: MatchFormState;
  setForm: (updater: (prev: MatchFormState) => MatchFormState) => void;
  catalogs: MatchOptionCatalog[];
  definitions: MatchDefinitions | null;
  categories: MatchCategory[];
  match?: AdminMatch | null;
}) {
  const patch = (partial: Partial<MatchFormState>) => setForm((prev) => ({ ...prev, ...partial }));
  const patchConfig = (partial: Partial<MatchConfigData>) => setForm((prev) => ({ ...prev, config: { ...prev.config, ...partial } }));
  const setGroupChoice = (group: 'gameplay' | 'rules' | 'event', key: string, value: { kind: 'preset' | 'custom'; value: string } | null) =>
    setForm((prev) => ({ ...prev, config: { ...prev.config, [group]: { ...prev.config[group], [key]: value } } }));

  const setCustom = (id: string, value: unknown) => setForm((prev) => ({ ...prev, customValues: { ...prev.customValues, [id]: value } }));

  const uploadTo = async (file: File | null, setter: (url: string) => void) => {
    if (!file) return;
    const result = await uploadMatchAdminMedia(file);
    setter(result.url);
  };

  const [uploading, setUploading] = useState<string | null>(null);
  const handleUpload = async (key: string, file: File | null, setter: (url: string) => void) => {
    setUploading(key);
    try {
      await uploadTo(file, setter);
    } finally {
      setUploading(null);
    }
  };

  const visibleFields = (definitions?.fields ?? []).filter((f) => f.visible && (f.audience ?? ['admin']).includes('admin')).sort((a, b) => a.order - b.order);
  const activeSections = (definitions?.sections ?? []).filter((s) => s.isActive);

  // Team System categories (reused for eligibility).
  const [teamCategories, setTeamCategories] = useState<EsportsCategory[]>([]);
  const [competitionTypes, setCompetitionTypes] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    void fetchEsportsCategories().then(setTeamCategories).catch(() => undefined);
    void import('@/lib/match-api').then((m) => m.fetchAdminCompetitionTypes()).then(setCompetitionTypes).catch(() => undefined);
  }, []);
  void setTeamCategories;
  void setCompetitionTypes;

  const eligibilityCategoryOptions =
    teamCategories.length > 0
      ? teamCategories.map((c) => ({ id: c.id, name: c.name }))
      : [
          { id: 'normal', name: 'Normal' },
          { id: 'mtn', name: 'MTN' },
          { id: 'htn', name: 'HTN' },
          { id: 'true-adam', name: 'True Adam' },
          { id: 'nepal-best', name: 'Nepal Best' },
        ];
  const categoryNameOf = (id: string) => eligibilityCategoryOptions.find((c) => c.id === id)?.name ?? id;
  const eligibilityPreview: string[] = [];
  if (form.eligibility.allTeams) eligibilityPreview.push('Open to all active teams');
  else if (form.eligibility.categoryIds.length > 0)
    eligibilityPreview.push(`Teams from: ${form.eligibility.categoryIds.map(categoryNameOf).join(', ')}`);
  if (form.eligibility.minTeamRanking) eligibilityPreview.push(`Team rank #${form.eligibility.minTeamRanking} or better`);
  if (form.eligibility.maxTeamRanking) eligibilityPreview.push(`Team rank up to #${form.eligibility.maxTeamRanking}`);
  if (form.eligibility.minTeamMembers) eligibilityPreview.push(`Minimum ${form.eligibility.minTeamMembers} players`);
  if (form.eligibility.maxTeamMembers) eligibilityPreview.push(`Maximum ${form.eligibility.maxTeamMembers} players`);
  if (form.eligibility.requireFreeFireProfile) eligibilityPreview.push('Complete Free Fire profile (IGN + UID)');
  if (form.eligibility.allowlistTeamIds.length) eligibilityPreview.push(`${form.eligibility.allowlistTeamIds.length} selected team(s) allowed`);
  if (form.eligibility.blocklistTeamIds.length) eligibilityPreview.push(`${form.eligibility.blocklistTeamIds.length} team(s) blocked`);
  if (form.eligibility.overrideTeamIds && form.eligibility.overrideTeamIds.length)
    eligibilityPreview.push(`${form.eligibility.overrideTeamIds.length} team(s) overridden by admin`);
  if (form.eligibility.customRequirements) eligibilityPreview.push(form.eligibility.customRequirements);

  return (
    <div className="space-y-4">
      {/* BASIC */}
      <Section title="Basic Information" defaultOpen>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Match title">
            <input className="input" value={form.title} onChange={(e) => patch({ title: e.target.value })} placeholder="e.g. MTN Weekly Showdown #4" />
          </Field>
          <Field label="Match category">
            <div className="flex gap-2">
              <select className="input" value={form.categoryId} onChange={(e) => patch({ categoryId: e.target.value })}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {form.categoryId === 'custom' ? (
                <input className="input" value={form.categoryName} onChange={(e) => patch({ categoryName: e.target.value })} placeholder="Custom category name" />
              ) : null}
            </div>
          </Field>
        </div>
        <Field label="Description">
          <textarea className="input" rows={3} value={form.description} onChange={(e) => patch({ description: e.target.value })} placeholder="About the match…" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cover image" hint="upload or paste URL">
            <div className="flex gap-2">
              <input className="input" value={form.coverImageUrl} onChange={(e) => patch({ coverImageUrl: e.target.value })} placeholder="https://…" />
              <label className="btn-secondary btn-sm cursor-pointer">
                {uploading === 'cover' ? 'Uploading…' : 'Upload'}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleUpload('cover', e.target.files?.[0] ?? null, (url) => patch({ coverImageUrl: url }))} />
              </label>
            </div>
          </Field>
          <Field label="Video URL">
            <input className="input" value={form.videoUrl} onChange={(e) => patch({ videoUrl: e.target.value })} placeholder="https://… (optional)" />
          </Field>
        </div>
        <Field label="Additional images (gallery)">
          <div className="flex flex-wrap gap-2">
            {form.galleryUrls.map((url, i) => (
              <div key={`${url}-${i}`} className="flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-xs">
                <span className="max-w-[160px] truncate">{url}</span>
                <button type="button" className="text-danger" onClick={() => patch({ galleryUrls: form.galleryUrls.filter((_, idx) => idx !== i) })}>
                  ✕
                </button>
              </div>
            ))}
            <label className="btn-secondary btn-sm cursor-pointer">
              + Add image
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload('gallery', f, (url) => patch({ galleryUrls: [...form.galleryUrls, url] })); }} />
            </label>
          </div>
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Status">
            <select className="input" value={form.status} onChange={(e) => patch({ status: e.target.value as AdminMatch['status'] })}>
              {['draft', 'active', 'playing', 'expired', 'success', 'cancelled', 'archived'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
          <Field label={match?.classification === 'creator' ? 'Creator match type' : 'Competition type'} hint={match?.classification === 'creator' ? 'Creator match classification is controlled by creator policy.' : 'eSports vs Competitive'}>
            {match?.classification === 'creator' ? (
              <input className="input" value={form.competitionType} readOnly />
            ) : (
              <select
                className="input"
                value={form.competitionType}
                onChange={(e) => {
                  const value = e.target.value;
                  patch({ competitionType: value, classification: value === 'esports' ? 'esports' : 'competitive' });
                }}
              >
                <option value="esports">eSports (Normal / MTN / HTN / True Adam / Nepal Best)</option>
                {competitionTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Visibility" hint="public / private / hidden / invite-only">
            <select className="input" value={form.visibility} onChange={(e) => patch({ visibility: e.target.value as MatchFormState['visibility'] })}>
              <option value="public">Public</option>
              <option value="private">Private (invited / registered only)</option>
              <option value="hidden">Hidden (invite only)</option>
              <option value="invite_only">Invite only</option>
            </select>
          </Field>
          <Field label="Registration type">
            <select className="input" value={form.registrationType} onChange={(e) => patch({ registrationType: e.target.value as 'team' | 'individual' })}>
              <option value="team">Team registration (Team System)</option>
              <option value="individual">Individual registration (user profile)</option>
            </select>
          </Field>
          <Field label="Approval">
            <select className="input" value={form.approvalMode} onChange={(e) => patch({ approvalMode: e.target.value as 'auto' | 'manual' })}>
              <option value="auto">Automatic approval</option>
              <option value="manual">Manual admin approval</option>
            </select>
          </Field>
          {form.registrationType === 'individual' ? (
            <Field label="Max players (individual)" hint="empty = unlimited">
              <input type="number" min={1} className="input" value={form.maxPlayers ?? ''} onChange={(e) => patch({ maxPlayers: e.target.value === '' ? null : Number(e.target.value) })} placeholder="optional" />
            </Field>
          ) : null}
          <Field label="Registration">
            <label className="flex items-center gap-2 pt-2 text-sm text-slate-300">
              <input type="checkbox" checked={form.registrationEnabled} onChange={(e) => patch({ registrationEnabled: e.target.checked })} />
              Accept registrations
            </label>
          </Field>
          <Field label="Featured">
            <label className="flex items-center gap-2 pt-2 text-sm text-slate-300">
              <input type="checkbox" checked={form.featured} onChange={(e) => patch({ featured: e.target.checked })} />
              Pin this match at the top
            </label>
          </Field>
        </div>
      </Section>

      {/* SCHEDULE */}
      <Section title="Schedule">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Match date">
            <input type="date" className="input" value={form.matchDate} onChange={(e) => patch({ matchDate: e.target.value })} />
          </Field>
          <Field label="Start time">
            <input type="time" className="input" value={form.startTime} onChange={(e) => patch({ startTime: e.target.value })} />
          </Field>
          <Field label="End time">
            <input type="time" className="input" value={form.endTime} onChange={(e) => patch({ endTime: e.target.value })} />
          </Field>
          <Field label="Timezone">
            <input className="input" value={form.timezone} onChange={(e) => patch({ timezone: e.target.value })} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">Auto-expiry: active matches whose start time passes by the configured hours are marked expired (admin can override status at any time).</p>
      </Section>

      {/* GAME MODE */}
      <Section title="Game Mode">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Game mode">
            <select className="input w-56" value={form.config.gameMode.value} onChange={(e) => patchConfig({ gameMode: { value: e.target.value, custom: form.config.gameMode.custom } })}>
              {catalogOptions(catalogs, 'gameMode').map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          {form.config.gameMode.value === 'custom' ? (
            <Field label="Custom game mode">
              <input className="input w-56" value={form.config.gameMode.custom} onChange={(e) => patchConfig({ gameMode: { value: 'custom', custom: e.target.value } })} />
            </Field>
          ) : null}
        </div>
      </Section>

      {/* MAPS */}
      <Section title="Map Selection" subtitle="multiple allowed">
        <div className="flex flex-wrap gap-2">
          {catalogOptions(catalogs, 'maps').map((o) => {
            const selected = form.config.maps.some((m) => m.value === o.value);
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => {
                  const exists = form.config.maps.find((m) => m.value === o.value);
                  patchConfig({
                    maps: exists ? form.config.maps.filter((m) => m.value !== o.value) : [...form.config.maps, { value: o.value, custom: '' }],
                  });
                  void selected;
                }}
                className={`btn btn-sm ${selected ? 'bg-primary text-white' : 'border border-border bg-surface text-slate-300'}`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        {form.config.maps.some((m) => m.value === 'custom') ? (
          <Field label="Custom map name">
            <input
              className="input"
              value={form.config.maps.find((m) => m.value === 'custom')?.custom ?? ''}
              onChange={(e) => patchConfig({ maps: form.config.maps.map((m) => (m.value === 'custom' ? { ...m, custom: e.target.value } : m)) })}
            />
          </Field>
        ) : null}
      </Section>

      {/* TEAM CONFIG */}
      <Section title="Team Configuration" defaultOpen>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Team mode">
            <select className="input" value={form.config.team.mode} onChange={(e) => patchConfig({ team: { ...form.config.team, mode: e.target.value } })}>
              {catalogOptions(catalogs, 'team.mode').map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          {form.config.team.mode === 'custom' ? (
            <Field label="Custom mode">
              <input className="input" value={form.config.team.customMode} onChange={(e) => patchConfig({ team: { ...form.config.team, customMode: e.target.value } })} />
            </Field>
          ) : null}
          <Field label="Players (squad size)">
            <input type="number" min={1} max={60} className="input" value={form.config.team.players} onChange={(e) => patchConfig({ team: { ...form.config.team, players: Number(e.target.value) || 4 } })} />
          </Field>
          <Field label="Min level">
            <input type="number" className="input" value={form.config.team.minLevel ?? ''} onChange={(e) => patchConfig({ team: { ...form.config.team, minLevel: e.target.value === '' ? null : Number(e.target.value) } })} placeholder="optional" />
          </Field>
          <Field label="Spectators">
            <input type="number" className="input" value={form.config.team.spectators ?? ''} onChange={(e) => patchConfig({ team: { ...form.config.team, spectators: e.target.value === '' ? null : Number(e.target.value) } })} placeholder="optional" />
          </Field>
          <Field label="Preset mode">
            <select className="input" value={form.config.team.presetMode} onChange={(e) => patchConfig({ team: { ...form.config.team, presetMode: e.target.value } })}>
              <option value="classic">Classic</option>
              <option value="custom">Custom</option>
            </select>
          </Field>
        </div>
        <p className="text-xs text-slate-500">
          A registered team contributes <b>{form.config.team.players}</b> players to the player counter. Registration requires the team to have at least this many active players.
        </p>
      </Section>

      {/* GAMEPLAY ATTRIBUTES */}
      <Section title="Gameplay Attributes">
        <div className="grid gap-3 sm:grid-cols-2">
          {['movementSpeed', 'hp', 'jumpHeight', 'ep', 'revival', 'supplyGadget', 'ammoLimit'].map((key) => {
            const label = catalogOptions(catalogs, `gameplay.${key}`) && (catalogs.find((c) => c.key === `gameplay.${key}`)?.label ?? key);
            const current = configChoice(form.config.gameplay[key]);
            return (
              <Field key={key} label={label}>
                <ChoiceEditor value={current} options={catalogOptions(catalogs, `gameplay.${key}`)} onChange={(v) => setGroupChoice('gameplay', key, v)} />
              </Field>
            );
          })}
        </div>
      </Section>

      {/* GAMEPLAY RULES */}
      <Section title="Gameplay Rules">
        <div className="grid gap-3 sm:grid-cols-2">
          {['warChest', 'loadout', 'friendlyFire', 'headshot', 'gunAttributes', 'genericEnemyOutfit', 'inGameMission', 'preciseAim', 'inMatchQuests'].map((key) => (
            <Field key={key} label={catalogs.find((c) => c.key === `rules.${key}`)?.label ?? key}>
              <ChoiceEditor value={configChoice(form.config.rules[key])} options={catalogOptions(catalogs, `rules.${key}`)} onChange={(v) => setGroupChoice('rules', key, v)} />
            </Field>
          ))}
        </div>
      </Section>

      {/* SKILLS / VOICE / ENV */}
      <Section title="Character Skills · Voice · Environment">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Character Skills">
            <ChoiceEditor value={configChoice(form.config.characterSkills)} options={catalogOptions(catalogs, 'characterSkills')} onChange={(v) => patchConfig({ characterSkills: v })} />
          </Field>
          <Field label="Voice Communication">
            <ChoiceEditor value={configChoice(form.config.voice)} options={catalogOptions(catalogs, 'voice')} onChange={(v) => patchConfig({ voice: v })} />
          </Field>
          <Field label="Environment">
            <ChoiceEditor value={configChoice(form.config.environment)} options={catalogOptions(catalogs, 'environment')} onChange={(v) => patchConfig({ environment: v })} />
          </Field>
        </div>
      </Section>

      {/* EVENT GAMEPLAY */}
      <Section title="Event Gameplay Settings">
        <div className="grid gap-3 sm:grid-cols-2">
          {['eventGameplay', 'airdrop', 'quitOutPenalty', 'zoneShrinkSpeed', 'vehicles', 'outOfZoneDamage', 'highTierLootZone', 'movingSafeZone', 'deathSpectate', 'switchPositions', 'blockEmulators'].map((key) => (
            <Field key={key} label={catalogs.find((c) => c.key === `event.${key}`)?.label ?? key}>
              <ChoiceEditor value={configChoice(form.config.event[key])} options={catalogOptions(catalogs, `event.${key}`)} onChange={(v) => setGroupChoice('event', key, v)} />
            </Field>
          ))}
        </div>
        <p className="rounded-lg bg-primary/10 p-2 text-xs text-primaryBright">
          These settings are configuration information for organizers. FFx Axis does not enforce these settings inside Free Fire — the organizer applies them in the in-game room.
        </p>
      </Section>

      {/* CUSTOM FIELDS */}
      {visibleFields.length > 0 ? (
        <Section title="Custom Fields" subtitle={`${visibleFields.length} configured`}>
          {activeSections
            .map((section) => ({ section, fields: visibleFields.filter((f) => f.sectionId === section.id) }))
            .filter((x) => x.fields.length > 0)
            .map(({ section, fields }) => (
              <div key={section.id} className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-400">{section.title}</div>
                {fields.map((def) => (
                  <CustomFieldInput key={def.id} def={def} value={form.customValues[def.id]} onChange={(v) => setCustom(def.id, v)} />
                ))}
              </div>
            ))}
        </Section>
      ) : null}

      {/* LINKS & BUTTONS */}
      <Section title="Social Links & Buttons">
        <div className="space-y-2">
          {form.socialLinks.map((l, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-5">
              <select className="input" value={l.platform} onChange={(e) => patch({ socialLinks: form.socialLinks.map((x, idx) => (idx === i ? { ...x, platform: e.target.value } : x)) })}>
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <input className="input" placeholder="Button title (e.g. Join Live)" value={l.title} onChange={(e) => patch({ socialLinks: form.socialLinks.map((x, idx) => (idx === i ? { ...x, title: e.target.value } : x)) })} />
              <input className="input sm:col-span-2" placeholder="https://…" value={l.url} onChange={(e) => patch({ socialLinks: form.socialLinks.map((x, idx) => (idx === i ? { ...x, url: e.target.value } : x)) })} />
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-xs text-slate-300">
                  <input type="checkbox" checked={l.visible} onChange={(e) => patch({ socialLinks: form.socialLinks.map((x, idx) => (idx === i ? { ...x, visible: e.target.checked } : x)) })} />
                  Visible
                </label>
                <button type="button" className="text-danger" onClick={() => patch({ socialLinks: form.socialLinks.filter((_, idx) => idx !== i) })}>
                  ✕
                </button>
              </div>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => patch({ socialLinks: [...form.socialLinks, { platform: 'youtube', title: '', url: '', icon: '', visible: true }] })}>
            + Add social link
          </button>
        </div>
        <div className="space-y-2 pt-2">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Custom Buttons</div>
          {form.buttons.map((b, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-5">
              <input className="input sm:col-span-2" placeholder="Button title" value={b.title} onChange={(e) => patch({ buttons: form.buttons.map((x, idx) => (idx === i ? { ...x, title: e.target.value } : x)) })} />
              <input className="input sm:col-span-2" placeholder="https://…" value={b.url} onChange={(e) => patch({ buttons: form.buttons.map((x, idx) => (idx === i ? { ...x, url: e.target.value } : x)) })} />
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-xs text-slate-300">
                  <input type="checkbox" checked={b.visible} onChange={(e) => patch({ buttons: form.buttons.map((x, idx) => (idx === i ? { ...x, visible: e.target.checked } : x)) })} />
                  Visible
                </label>
                <button type="button" className="text-danger" onClick={() => patch({ buttons: form.buttons.filter((_, idx) => idx !== i) })}>
                  ✕
                </button>
              </div>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => patch({ buttons: [...form.buttons, { title: '', url: '', icon: '', visible: true }] })}>
            + Add custom button
          </button>
        </div>
      </Section>

      {/* ORGANIZER */}
      <Section title="Organizer">
        <div className="flex gap-2">
          {(['default', 'custom'] as const).map((k) => (
            <button key={k} type="button" onClick={() => patch({ organizerKind: k })} className={`btn btn-sm ${form.organizerKind === k ? 'bg-primary text-white' : 'border border-border bg-surface text-slate-300'}`}>
              {k === 'default' ? 'Default FFx Axis' : 'Custom organizer'}
            </button>
          ))}
        </div>
        {form.organizerKind === 'custom' ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Organizer name">
                <input className="input" value={form.organizerName} onChange={(e) => patch({ organizerName: e.target.value })} />
              </Field>
              <Field label="Website">
                <input className="input" value={form.organizerWebsite} onChange={(e) => patch({ organizerWebsite: e.target.value })} placeholder="https://…" />
              </Field>
            </div>
            <Field label="Description">
              <textarea className="input" rows={2} value={form.organizerDescription} onChange={(e) => patch({ organizerDescription: e.target.value })} />
            </Field>
            <Field label="Organizer profile image">
              <div className="flex gap-2">
                <input className="input" value={form.organizerImage} onChange={(e) => patch({ organizerImage: e.target.value })} placeholder="https://…" />
                <label className="btn-secondary btn-sm cursor-pointer">
                  Upload
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleUpload('organizer', e.target.files?.[0] ?? null, (url) => patch({ organizerImage: url }))} />
                </label>
              </div>
            </Field>
          </div>
        ) : null}
      </Section>

      {/* ELIGIBILITY */}
      <Section title="Eligibility">
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={form.eligibility.allTeams} onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, allTeams: e.target.checked } }))} />
          All eligible teams may register
        </label>
        {!form.eligibility.allTeams ? (
          <Field label="Allowed team categories" hint="Team System categories">
            <div className="flex flex-wrap gap-2">
              {eligibilityCategoryOptions.map((cat) => {
                const checked = form.eligibility.categoryIds.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        eligibility: {
                          ...prev.eligibility,
                          categoryIds: checked ? prev.eligibility.categoryIds.filter((c) => c !== cat.id) : [...prev.eligibility.categoryIds, cat.id],
                        },
                      }))
                    }
                    className={`btn btn-sm ${checked ? 'bg-primary text-white' : 'border border-border bg-surface text-slate-300'}`}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </Field>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Min team ranking">
            <input type="number" className="input" value={form.eligibility.minTeamRanking ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, minTeamRanking: e.target.value === '' ? null : Number(e.target.value) } }))} placeholder="optional" />
          </Field>
          <Field label="Max team ranking">
            <input type="number" className="input" value={form.eligibility.maxTeamRanking ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, maxTeamRanking: e.target.value === '' ? null : Number(e.target.value) } }))} placeholder="optional" />
          </Field>
          <Field label="Min team members">
            <input type="number" className="input" value={form.eligibility.minTeamMembers ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, minTeamMembers: e.target.value === '' ? null : Number(e.target.value) } }))} placeholder={`default ${form.config.team.players}`} />
          </Field>
          <Field label="Max team members">
            <input type="number" className="input" value={form.eligibility.maxTeamMembers ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, maxTeamMembers: e.target.value === '' ? null : Number(e.target.value) } }))} placeholder="optional" />
          </Field>
        </div>
        <Field label="Allowed team IDs (allowlist, comma separated)" hint="team internal id">
          <input
            className="input font-mono text-xs"
            value={form.eligibility.allowlistTeamIds.join(', ')}
            onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, allowlistTeamIds: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) } }))}
            placeholder="Invitation-only: paste team ids"
          />
        </Field>
        <Field label="Blocked team IDs (blocklist, comma separated)">
          <input
            className="input font-mono text-xs"
            value={form.eligibility.blocklistTeamIds.join(', ')}
            onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, blocklistTeamIds: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) } }))}
            placeholder="Teams that can never register"
          />
        </Field>
        <Field label="Admin override team IDs (always allowed)" hint="bypasses other rules">
          <input
            className="input font-mono text-xs"
            value={(form.eligibility.overrideTeamIds ?? []).join(', ')}
            onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, overrideTeamIds: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) } }))}
            placeholder="Teams manually allowed regardless of eligibility"
          />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={form.eligibility.requireFreeFireProfile} onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, requireFreeFireProfile: e.target.checked } }))} />
          Require complete Free Fire profile (IGN + UID) for all team members
        </label>
        <Field label="Custom eligibility requirements">
          <textarea className="input" rows={2} value={form.eligibility.customRequirements} onChange={(e) => setForm((prev) => ({ ...prev, eligibility: { ...prev.eligibility, customRequirements: e.target.value } }))} placeholder="Shown to captains…" />
        </Field>
        {eligibilityPreview.length > 0 ? (
          <div className="rounded-lg bg-primary/10 p-3 text-xs text-primaryBright">
            <div className="mb-1 font-bold uppercase tracking-wide">Eligibility shown on match page</div>
            <ul className="list-disc space-y-0.5 pl-4">
              {eligibilityPreview.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </Section>

      {/* CAPACITY */}
      <Section title="Registration Capacity & Waitlist">
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={form.capacity.unlimitedRegistrations} onChange={(e) => setForm((prev) => ({ ...prev, capacity: { ...prev.capacity, unlimitedRegistrations: e.target.checked } }))} />
          Unlimited team registrations
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          {!form.capacity.unlimitedRegistrations ? (
            <Field label="Max registered teams">
              <input type="number" className="input" value={form.capacity.maxRegisteredTeams ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, capacity: { ...prev.capacity, maxRegisteredTeams: e.target.value === '' ? null : Number(e.target.value) } }))} />
            </Field>
          ) : null}
          <Field label="Actual room capacity" hint="teams">
            <input type="number" className="input" value={form.capacity.roomCapacity ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, capacity: { ...prev.capacity, roomCapacity: e.target.value === '' ? null : Number(e.target.value) } }))} placeholder="optional" />
          </Field>
          <Field label="Registration closes at">
            <input type="datetime-local" className="input" value={form.capacity.registrationClosesAt ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, capacity: { ...prev.capacity, registrationClosesAt: e.target.value || null } }))} />
          </Field>
          <Field label="Registration opens at">
            <input type="datetime-local" className="input" value={form.capacity.registrationOpensAt ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, capacity: { ...prev.capacity, registrationOpensAt: e.target.value || null } }))} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={form.capacity.waitlist} onChange={(e) => setForm((prev) => ({ ...prev, capacity: { ...prev.capacity, waitlist: e.target.checked } }))} />
            Enable waitlist when full
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={form.capacity.allowCancel} onChange={(e) => setForm((prev) => ({ ...prev, capacity: { ...prev.capacity, allowCancel: e.target.checked } }))} />
            Captains can cancel registration
          </label>
        </div>
      </Section>

      {/* RULES */}
      <Section title="Match Rules Text">
        <textarea className="input" rows={4} value={form.rulesText} onChange={(e) => patch({ rulesText: e.target.value })} placeholder="Rules shown on the match page…" />
      </Section>

      {match ? (
        <div className="rounded-lg border border-border bg-raised p-3 text-xs text-slate-400">
          Match ID: <span className="font-mono text-primaryBright">{match.id}</span> · Registered {match.registeredTeams} teams / {match.registeredPlayers} players
        </div>
      ) : null}
    </div>
  );
}

function CustomFieldInput({ def, value, onChange }: { def: MatchFieldDefinition; value: unknown; onChange: (v: unknown) => void }) {
  const labelNode = (
    <>
      {def.label}
      {def.required ? <span className="ml-1 text-danger">*</span> : null}
    </>
  );
  switch (def.type) {
    case 'long_text':
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <textarea className="input" rows={2} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
        </Field>
      );
    case 'number':
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <input type="number" className="input" value={value === undefined || value === null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
        </Field>
      );
    case 'yes_no':
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <select className="input w-40" value={value === undefined || value === null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? '' : e.target.value === 'true' || e.target.value === 'yes')}>
            <option value="">— Not set —</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
        </Field>
      );
    case 'dropdown':
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <select className="input" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
            <option value="">— Not set —</option>
            {def.options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </Field>
      );
    case 'multi_select': {
      const arr = Array.isArray(value) ? (value as string[]) : [];
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <div className="flex flex-wrap gap-2">
            {def.options.map((o) => {
              const checked = arr.includes(o);
              return (
                <button key={o} type="button" onClick={() => onChange(checked ? arr.filter((x) => x !== o) : [...arr, o])} className={`btn btn-sm ${checked ? 'bg-primary text-white' : 'border border-border bg-surface text-slate-300'}`}>
                  {o}
                </button>
              );
            })}
          </div>
        </Field>
      );
    }
    case 'date':
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <input type="date" className="input" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
        </Field>
      );
    case 'time':
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <input type="time" className="input" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
        </Field>
      );
    case 'datetime':
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <input type="datetime-local" className="input" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
        </Field>
      );
    case 'url':
    case 'image':
    case 'video':
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <input className="input" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} placeholder={def.type === 'url' ? 'https://…' : 'Image/video URL or upload'} />
        </Field>
      );
    default:
      return (
        <Field label={labelNode} hint={def.description || undefined}>
          <input className="input" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
        </Field>
      );
  }
}