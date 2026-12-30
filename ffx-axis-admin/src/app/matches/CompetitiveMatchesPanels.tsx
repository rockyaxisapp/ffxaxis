'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  createCompetitionType,
  createMatchTemplate,
  deleteCompetitionType,
  deleteMatchTemplate,
  fetchAdminCompetitionTypes,
  fetchMatchList,
  fetchMatchTemplates,
  updateCompetitionType,
} from '@/lib/match-api';
import type { AdminMatch, CompetitionTypeAdmin, MatchTemplateRecord } from '@/lib/match-api';

function fmt(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

/** Competition types manager (admin-configurable, used by Competitive Matches filter + create form). */
export function CompetitionTypesPanel({ onNotice, onError }: { onNotice: (msg: string) => void; onError: (msg: string) => void }) {
  const [types, setTypes] = useState<CompetitionTypeAdmin[]>([]);
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [id, setId] = useState('');
  const [registrationType, setRegistrationType] = useState<'team' | 'individual'>('team');
  const [order, setOrder] = useState('100');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setTypes(await fetchAdminCompetitionTypes());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load competition types');
    }
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (label.trim().length < 2) {
      onError('Label must be at least 2 characters');
      return;
    }
    setSaving(true);
    try {
      await createCompetitionType({
        ...(id.trim() ? { id: id.trim() } : {}),
        label: label.trim(),
        description: description.trim(),
        defaultRegistrationType: registrationType,
        order: Number(order) || 100,
        active: true,
      });
      setLabel('');
      setDescription('');
      setId('');
      onNotice('Competition type created — available in Competitive Matches and the Create Match form');
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (t: CompetitionTypeAdmin) => {
    try {
      await updateCompetitionType(t.id, { active: !t.active });
      onNotice(`Competition type ${t.active ? 'disabled' : 'enabled'}`);
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const remove = async (t: CompetitionTypeAdmin) => {
    if (typeof window !== 'undefined' && !window.confirm(`Delete competition type "${t.label}"? Existing matches keep their data.`)) return;
    try {
      await deleteCompetitionType(t.id);
      onNotice('Competition type deleted');
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="card">
        <h2 className="mb-3 text-lg font-bold">Create a competition type</h2>
        <p className="mb-3 text-xs text-slate-400">
          Competition types are separate from eSports categories. New types automatically appear in the Competitive Matches filter and
          the Create Match form. Historical matches are preserved if a type is disabled.
        </p>
        <div className="grid gap-3 sm:grid-cols-5">
          <div>
            <label className="label">Label</label>
            <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Special Events" />
          </div>
          <div>
            <label className="label">Id (optional)</label>
            <input className="input" value={id} onChange={(e) => setId(e.target.value)} placeholder="auto-generated" />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Description</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <label className="label">Order</label>
            <input type="number" className="input" value={order} onChange={(e) => setOrder(e.target.value)} />
          </div>
          <div>
            <label className="label">Default registration</label>
            <select className="input" value={registrationType} onChange={(e) => setRegistrationType(e.target.value as 'team' | 'individual')}>
              <option value="team">Team</option>
              <option value="individual">Individual</option>
            </select>
          </div>
        </div>
        <button className="btn-primary mt-3" disabled={saving} onClick={() => void create()}>
          {saving ? 'Creating…' : 'Create competition type'}
        </button>
      </div>

      <div className="card overflow-x-auto">
        <h2 className="mb-3 text-lg font-bold">Competition types</h2>
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-400">
            <tr>
              <th className="pb-2">Label</th>
              <th className="pb-2">Id</th>
              <th className="pb-2">Default reg.</th>
              <th className="pb-2">Order</th>
              <th className="pb-2">Status</th>
              <th className="pb-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {types.map((t) => (
              <tr key={t.id}>
                <td className="py-2 font-semibold">{t.label}</td>
                <td className="py-2 font-mono text-xs text-slate-400">{t.id}</td>
                <td className="py-2 text-slate-300">{t.defaultRegistrationType}</td>
                <td className="py-2">
                  <input
                    type="number"
                    className="input w-20"
                    value={t.order}
                    onChange={async (e) => {
                      try {
                        await updateCompetitionType(t.id, { order: Number(e.target.value) || 0 });
                        await load();
                      } catch (err) {
                        onError(err instanceof Error ? err.message : 'Update failed');
                      }
                    }}
                  />
                </td>
                <td className="py-2">
                  <span className={`badge ${t.active ? 'bg-success/10 text-success' : 'bg-slate-600/30 text-slate-400'}`}>{t.active ? 'ACTIVE' : 'DISABLED'}</span>
                </td>
                <td className="py-2">
                  <div className="flex gap-2">
                    <button className="btn-secondary btn-sm" onClick={() => void toggle(t)}>
                      {t.active ? 'Disable' : 'Enable'}
                    </button>
                    {!t.isDefault ? (
                      <button className="btn-danger btn-sm" onClick={() => void remove(t)}>
                        Delete
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Competitive Matches list + templates manager. */
export function CompetitiveMatchesPanel({
  onNotice,
  onError,
  onOpenMatch,
}: {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onOpenMatch: (id: string) => void;
}) {
  const [matches, setMatches] = useState<AdminMatch[]>([]);
  const [templates, setTemplates] = useState<MatchTemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchMatchList({ q: q.trim() || undefined });
      setMatches(list.matches.filter((m) => m.classification === 'competitive'));
      setTemplates(await fetchMatchTemplates());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load competitive matches');
    } finally {
      setLoading(false);
    }
  }, [q, onError]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 300);
    return () => clearTimeout(t);
  }, [load]);

  const saveTemplate = async (match: AdminMatch) => {
    const name = tplName.trim() || `${match.title} template`;
    try {
      await createMatchTemplate({
        name,
        description: tplDesc.trim(),
        competitionType: match.competitionType,
        config: match.config,
        eligibility: match.eligibility,
        capacity: match.capacity,
        rulesText: match.rulesText,
        organizer: match.organizer,
        coverImageUrl: match.coverImageUrl,
      });
      setTplName('');
      setTplDesc('');
      onNotice('Template saved');
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Template save failed');
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="card">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Competitive Matches</h2>
            <p className="text-xs text-slate-400">
              Fun Matches, Tournaments, Giveaways, Private Matches and custom competition types. Created using the same Create Match
              form (choose a competition type).
            </p>
          </div>
          <input className="input w-64" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search competitive matches" />
        </div>
      </div>

      <div className="card overflow-x-auto">
        <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">Competitive matches ({matches.length})</h3>
        {loading ? (
          <div className="text-slate-400">Loading…</div>
        ) : matches.length === 0 ? (
          <div className="text-slate-400">No competitive matches yet. Create one from the Create Match tab and pick a competition type.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-400">
              <tr>
                <th className="pb-2">Title</th>
                <th className="pb-2">Competition</th>
                <th className="pb-2">Registration</th>
                <th className="pb-2">Visibility</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Registered</th>
                <th className="pb-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {matches.map((m) => (
                <tr key={m.id} className="hover:bg-raised">
                  <td className="py-2 font-semibold">{m.title}</td>
                  <td className="py-2 text-slate-300">{m.competitionType}</td>
                  <td className="py-2 text-slate-300">{m.registrationType === 'individual' ? 'Individual' : 'Team'}</td>
                  <td className="py-2 text-slate-300">{m.visibility ?? 'public'}</td>
                  <td className="py-2">{m.status}</td>
                  <td className="py-2">
                    {m.registeredTeams} teams · {m.registeredPlayers} players
                  </td>
                  <td className="py-2">
                    <button className="btn-secondary btn-sm" onClick={() => onOpenMatch(m.id)}>
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">Match templates</h3>
        <p className="mb-2 text-xs text-slate-400">Save a match configuration as a template and reuse it (game mode, maps, team config, eligibility, capacity).</p>
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <input className="input" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Template name" />
          <input className="input" value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder="Description (optional)" />
        </div>
        <div className="space-y-2">
          {templates.map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-raised p-2 text-sm">
              <div>
                <div className="font-semibold">{t.name}</div>
                <div className="text-xs text-slate-400">{t.description || '—'} · {t.competitionType || 'any'}</div>
              </div>
              <button
                className="btn-danger btn-sm"
                onClick={async () => {
                  try {
                    await deleteMatchTemplate(t.id);
                    onNotice('Template deleted');
                    await load();
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Delete failed');
                  }
                }}
              >
                Delete
              </button>
            </div>
          ))}
          {templates.length === 0 ? <div className="text-sm text-slate-400">No templates yet.</div> : null}
        </div>
        {matches.length > 0 ? (
          <div className="mt-3">
            <div className="mb-2 text-xs text-slate-400">Create a template from an existing match:</div>
            <div className="flex flex-wrap gap-2">
              {matches.slice(0, 10).map((m) => (
                <button key={m.id} className="btn-secondary btn-sm" onClick={() => void saveTemplate(m)}>
                  From “{m.title.slice(0, 26)}”
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="text-xs text-slate-500">Last refreshed {fmt(new Date().toISOString())}</div>
    </div>
  );
}