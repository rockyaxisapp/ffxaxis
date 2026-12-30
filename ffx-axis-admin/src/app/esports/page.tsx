'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  fetchEsportsAudit,
  fetchEsportsCategories,
  fetchEsportsDashboard,
  fetchEsportsHistory,
  fetchEsportsIntegrity,
  fetchEsportsTeams,
  patchEsportsTeam,
  deleteEsportsTeam,
  promoteEsportsTeam,
  swapEsportsRanking,
  updateEsportsCategory,
  createEsportsCategory,
  addEsportsMember,
  removeEsportsMember,
  changeEsportsLeader,
  searchPlayersForTeam,
  fetchTeamSettings,
  updateTeamSettings,
} from '@/lib/esports-api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type {
  EsportsAuditLog,
  EsportsCategory,
  EsportsDashboard,
  EsportsHistoryEntry,
  EsportsTeam,
} from '@/lib/types';

type Tab = 'overview' | 'teams' | 'categories' | 'ranking' | 'history' | 'fairness' | 'settings';

function fmtDate(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function StatusBadge({ status }: { status: EsportsTeam['status'] }) {
  const cls =
    status === 'active'
      ? 'bg-success/10 text-success'
      : status === 'suspended'
        ? 'bg-warning/10 text-warning'
        : status === 'banned'
          ? 'bg-danger/10 text-danger'
          : 'bg-slate-600/30 text-slate-400';
  return <span className={`badge ${cls}`}>{status.toUpperCase()}</span>;
}

function TeamSettingsTab({
  onNotice,
  onError,
}: {
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof fetchTeamSettings>> | null>(null);
  const [globalLimit, setGlobalLimit] = useState('');
  const [maxMembers, setMaxMembers] = useState('4');
  const [creationEnabled, setCreationEnabled] = useState(true);
  const [joiningEnabled, setJoiningEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  const applyLoaded = (s: Awaited<ReturnType<typeof fetchTeamSettings>>) => {
    setSettings(s);
    setGlobalLimit(s.globalTeamLimit === null ? '' : String(s.globalTeamLimit));
    setMaxMembers(String(s.maxMembersPerTeam));
    setCreationEnabled(s.teamCreationEnabled);
    setJoiningEnabled(s.teamJoiningEnabled);
  };

  const load = useCallback(async () => {
    try {
      applyLoaded(await fetchTeamSettings());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load team settings');
    }
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const parsedLimit = globalLimit.trim() === '' ? null : Number(globalLimit);
      if (parsedLimit !== null && (!Number.isFinite(parsedLimit) || parsedLimit < 0 || Math.floor(parsedLimit) !== parsedLimit)) {
        onError('Global team limit must be a whole number (0 = none allowed), or leave blank for unlimited.');
        return;
      }
      const parsedMembers = Number(maxMembers);
      if (!Number.isFinite(parsedMembers) || parsedMembers < 2 || parsedMembers > 10) {
        onError('Max members per team must be between 2 and 10.');
        return;
      }
      const next = await updateTeamSettings({
        globalTeamLimit: parsedLimit,
        maxMembersPerTeam: parsedMembers,
        teamCreationEnabled: creationEnabled,
        teamJoiningEnabled: joiningEnabled,
      });
      applyLoaded(next);
      onNotice('Team settings saved');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save team settings');
    } finally {
      setSaving(false);
    }
  };

  if (!settings) return <div className="mt-4 text-slate-400">Loading team settings…</div>;

  return (
    <div className="mt-4 space-y-4">
      <div className="card space-y-4">
        <div>
          <h2 className="text-lg font-bold">Team system settings</h2>
          <p className="text-xs text-slate-400">
            Global controls for the Team System. One team per player is always enforced. Standard team size is 4 (leader + 3).
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Global team limit (blank = unlimited)</label>
            <input
              className="input"
              inputMode="numeric"
              value={globalLimit}
              onChange={(e) => setGlobalLimit(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Unlimited"
            />
          </div>
          <div>
            <label className="label">Max members per team (2–10)</label>
            <input
              className="input"
              inputMode="numeric"
              value={maxMembers}
              onChange={(e) => setMaxMembers(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="4"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={creationEnabled} onChange={(e) => setCreationEnabled(e.target.checked)} />
            Team creation enabled
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={joiningEnabled} onChange={(e) => setJoiningEnabled(e.target.checked)} />
            Team joining (accept invitations) enabled
          </label>
        </div>

        <div className="text-xs text-slate-500">
          Per-category team limits are configured in the <b>Categories</b> tab. Official categories: Normal, MTN, HTN,
          True Adam, Nepal Best. Admins may add custom categories from the Categories tab.
        </div>

        <div>
          <button className="btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

function OverviewTab({ dashboard }: { dashboard: EsportsDashboard | null }) {
  if (!dashboard) return <div className="mt-4 text-slate-400">Loading dashboard…</div>;
  const cards = [
    { label: 'Total registered teams', value: dashboard.totalTeams },
    { label: 'Active team members', value: dashboard.activeMembers },
    { label: 'Pending invitations', value: dashboard.pendingInvitations },
    { label: 'Suspended teams', value: dashboard.suspended },
    { label: 'Banned teams', value: dashboard.banned },
  ];
  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className="card">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{c.label}</div>
            <div className="mt-1 text-3xl font-extrabold text-primaryBright">{c.value}</div>
          </div>
        ))}
      </div>
      <div className="card">
        <h2 className="mb-3 text-lg font-bold">Teams by section</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {dashboard.byCategory.map((c) => (
            <div key={c.id} className="rounded-xl border border-border bg-raised p-4">
              <div className="text-sm font-semibold text-slate-300">{c.name}</div>
              <div className="mt-1 text-2xl font-extrabold">{c.count}</div>
            </div>
          ))}
          {dashboard.byCategory.length === 0 ? <div className="text-slate-400">No categories configured.</div> : null}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

function CategoryRow({
  category,
  onSaved,
  onError,
}: {
  category: EsportsCategory;
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState(category.name);
  const [description, setDescription] = useState(category.description);
  const [teamLimit, setTeamLimit] = useState(category.teamLimit === null ? '' : String(category.teamLimit));
  const [rankingEnabled, setRankingEnabled] = useState(category.rankingEnabled);
  const [rankingLimit, setRankingLimit] = useState(category.rankingLimit === null ? '' : String(category.rankingLimit));
  const [order, setOrder] = useState(String(category.order));
  const [isActive, setIsActive] = useState(category.isActive);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await updateEsportsCategory(category.id, {
        name: name.trim(),
        description: description.trim(),
        teamLimit: teamLimit.trim() === '' ? null : Number(teamLimit),
        rankingEnabled,
        rankingLimit: rankingLimit.trim() === '' ? null : Number(rankingLimit),
        order: Number(order) || 0,
        isActive,
      });
      onSaved('Category saved');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const archive = async () => {
    setSaving(true);
    try {
      await updateEsportsCategory(category.id, { archived: !category.archived, isActive: false });
      onSaved(category.archived ? 'Category restored' : 'Category archived');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Archive failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-raised p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-bold">{category.name}</span>
          <span className="badge bg-primary/10 text-primaryBright">{category.teamCount ?? 0} teams</span>
          {category.createEligible ? <span className="badge bg-success/10 text-success">CREATE ELIGIBLE</span> : null}
          {category.archived ? <span className="badge bg-slate-600/30 text-slate-400">ARCHIVED</span> : null}
          {!category.isActive && !category.archived ? <span className="badge bg-warning/10 text-warning">DISABLED</span> : null}
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary btn-sm" onClick={() => void archive()} disabled={saving}>
            {category.archived ? 'Restore' : 'Archive'}
          </button>
          <button className="btn-primary btn-sm" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Description</label>
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div>
          <label className="label">Display order</label>
          <input className="input" type="number" value={order} onChange={(e) => setOrder(e.target.value)} />
        </div>
        <div>
          <label className="label">Team limit (empty = unlimited)</label>
          <input className="input" type="number" min={0} value={teamLimit} onChange={(e) => setTeamLimit(e.target.value)} />
        </div>
        <div>
          <label className="label">Ranking limit</label>
          <input
            className="input"
            type="number"
            min={1}
            value={rankingLimit}
            onChange={(e) => setRankingLimit(e.target.value)}
            disabled={!rankingEnabled}
          />
        </div>
        <div className="flex items-end gap-4 pb-1">
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-300">
            <input type="checkbox" checked={rankingEnabled} onChange={(e) => setRankingEnabled(e.target.checked)} />
            Ranking enabled
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-300">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            Active
          </label>
        </div>
      </div>
    </div>
  );
}

function CategoriesTab({
  categories,
  onReload,
  onNotice,
  onError,
}: {
  categories: EsportsCategory[];
  onReload: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [teamLimit, setTeamLimit] = useState('');
  const [rankingEnabled, setRankingEnabled] = useState(true);
  const [rankingLimit, setRankingLimit] = useState('50');
  const [creating, setCreating] = useState(false);

  const create = async () => {
    if (name.trim().length < 2) {
      onError('Category name must be at least 2 characters');
      return;
    }
    setCreating(true);
    try {
      await createEsportsCategory({
        name: name.trim(),
        description: description.trim(),
        teamLimit: teamLimit.trim() === '' ? null : Number(teamLimit),
        rankingEnabled,
        rankingLimit: rankingEnabled ? Number(rankingLimit) || 1 : null,
        isActive: true,
      });
      setName('');
      setDescription('');
      setTeamLimit('');
      onNotice('Category created — it is now available in the mobile app');
      await onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create category');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="card">
        <h2 className="mb-3 text-lg font-bold">Create a new section</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label">Name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Nepal Elite" />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Description</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <label className="label">Team limit (empty = unlimited)</label>
            <input className="input" type="number" min={0} value={teamLimit} onChange={(e) => setTeamLimit(e.target.value)} />
          </div>
          <div>
            <label className="label">Ranking limit</label>
            <input
              className="input"
              type="number"
              min={1}
              value={rankingLimit}
              onChange={(e) => setRankingLimit(e.target.value)}
              disabled={!rankingEnabled}
            />
          </div>
          <div className="flex items-end gap-4 pb-1">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-300">
              <input type="checkbox" checked={rankingEnabled} onChange={(e) => setRankingEnabled(e.target.checked)} />
              Ranking enabled
            </label>
          </div>
          <div className="flex items-end">
            <button className="btn-primary" onClick={() => void create()} disabled={creating}>
              {creating ? 'Creating…' : 'Create section'}
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {categories.map((category) => (
          <CategoryRow key={category.id} category={category} onSaved={(m) => { onNotice(m); void onReload(); }} onError={onError} />
        ))}
        {categories.length === 0 ? <div className="text-slate-400">No categories configured yet.</div> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Team detail / management                                            */
/* ------------------------------------------------------------------ */

function TeamDetail({
  team,
  categories,
  onClose,
  onChanged,
  onNotice,
  onError,
}: {
  team: EsportsTeam;
  categories: EsportsCategory[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState(team.name);
  const [bio, setBio] = useState(team.bio);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [targetCategoryId, setTargetCategoryId] = useState(team.categoryId);
  const [ranking, setRanking] = useState(team.ranking === null ? '' : String(team.ranking));
  const [conflict, setConflict] = useState<'error' | 'swap' | 'displace'>('error');
  const [swapWith, setSwapWith] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState<{ uid: string; username: string; ign: string; gameUid: string }[]>([]);

  const run = async (label: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(label);
    try {
      await fn();
      onNotice(success);
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setBusy(null);
    }
  };

  const targetCategory = categories.find((c) => c.id === targetCategoryId) ?? null;

  const searchMembers = async () => {
    try {
      setMemberResults(await searchPlayersForTeam(memberQuery));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Search failed');
    }
  };

  return (
    <div className="mt-4 card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xl font-extrabold">{team.name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="badge bg-primary/10 text-primaryBright">TEAM ID {team.teamIdCode}</span>
            <StatusBadge status={team.status} />
            <span>
              {team.categoryName} {team.ranking !== null ? `· Rank #${team.ranking}` : ''}
            </span>
          </div>
        </div>
        <button className="btn-secondary btn-sm" onClick={onClose}>
          Close
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Team name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label">Short bio</label>
          <input className="input" value={bio} onChange={(e) => setBio(e.target.value)} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          className="btn-primary btn-sm"
          disabled={busy !== null}
          onClick={() => void run('save', () => patchEsportsTeam(team.id, { name: name.trim(), bio: bio.trim(), reason }), 'Team saved')}
        >
          Save details
        </button>
        {team.status !== 'suspended' ? (
          <button
            className="btn-secondary btn-sm"
            disabled={busy !== null}
            onClick={() => void run('suspend', () => patchEsportsTeam(team.id, { status: 'suspended', reason }), 'Team suspended')}
          >
            Suspend
          </button>
        ) : null}
        {team.status !== 'banned' ? (
          <button
            className="btn-danger btn-sm"
            disabled={busy !== null}
            onClick={() => void run('ban', () => patchEsportsTeam(team.id, { status: 'banned', reason }), 'Team banned')}
          >
            Ban
          </button>
        ) : null}
        {team.status !== 'active' ? (
          <button
            className="btn-secondary btn-sm"
            disabled={busy !== null}
            onClick={() => void run('restore', () => patchEsportsTeam(team.id, { status: 'active', reason }), 'Team restored')}
          >
            Restore to active
          </button>
        ) : null}
        <button
          className="btn-danger btn-sm"
          disabled={busy !== null}
          onClick={() => {
            if (typeof window !== 'undefined' && window.confirm('Delete this team? It will be archived and removed from public listings.')) {
              void run('delete', () => deleteEsportsTeam(team.id, reason || 'Deleted by admin'), 'Team deleted');
            }
          }}
        >
          Delete team
        </button>
      </div>

      <div>
        <label className="label">Reason (recorded in audit log &amp; qualification history)</label>
        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional reason" />
      </div>

      {/* Members */}
      <div>
        <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">Members ({team.memberCount}/4)</h3>
        <div className="space-y-2">
          {team.members.map((m) => (
            <div key={m.uid} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-raised p-3">
              <div>
                <div className="font-semibold">
                  @{m.username || 'player'} {m.role === 'leader' ? <span className="badge ml-1 bg-primary/10 text-primaryBright">LEADER</span> : null}
                </div>
                <div className="text-xs text-slate-400">
                  IGN {m.ign || '—'} · UID {m.gameUid || '—'}
                </div>
              </div>
              <div className="flex gap-2">
                {m.role !== 'leader' ? (
                  <button
                    className="btn-secondary btn-sm"
                    disabled={busy !== null}
                    onClick={() => void run(`leader-${m.uid}`, () => changeEsportsLeader(team.id, m.uid, reason), 'Team leader changed')}
                  >
                    Make leader
                  </button>
                ) : null}
                <button
                  className="btn-danger btn-sm"
                  disabled={busy !== null}
                  onClick={() => void run(`remove-${m.uid}`, () => removeEsportsMember(team.id, m.uid, reason), 'Member removed')}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
          {team.members.length === 0 ? <div className="text-sm text-slate-400">No active members.</div> : null}
        </div>
        {team.memberCount < 4 ? (
          <div className="mt-3">
            <label className="label">Add a player (username / IGN / UID)</label>
            <div className="flex gap-2">
              <input className="input" value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)} placeholder="Search FFx Axis player" />
              <button className="btn-secondary btn-sm" onClick={() => void searchMembers()}>
                Search
              </button>
            </div>
            {memberResults.length > 0 ? (
              <div className="mt-2 space-y-1">
                {memberResults.map((p) => (
                  <div key={p.uid} className="flex items-center justify-between rounded-lg border border-border bg-raised px-3 py-2 text-sm">
                    <span>
                      @{p.username} · {p.ign || '—'} · {p.gameUid || '—'}
                    </span>
                    <button
                      className="btn-primary btn-sm"
                      disabled={busy !== null}
                      onClick={() => void run(`add-${p.uid}`, () => addEsportsMember(team.id, p.uid), 'Member added')}
                    >
                      Add
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mt-2 text-xs text-slate-400">Roster is full (4/4). Remove a player before adding another.</div>
        )}
      </div>

      {/* Promotion / ranking */}
      <div>
        <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">Promotion, demotion &amp; ranking</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label">Target category</label>
            <select
              className="input"
              value={targetCategoryId}
              onChange={(e) => {
                setTargetCategoryId(e.target.value);
                const cat = categories.find((c) => c.id === e.target.value);
                if (cat && !cat.rankingEnabled) setRanking('');
              }}
            >
              {categories.filter((c) => c.isActive && !c.archived).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.teamCount ?? 0}/{c.teamLimit ?? '∞'})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Ranking {targetCategory?.rankingEnabled ? `(1–${targetCategory.rankingLimit ?? '?'})` : '(disabled)'}</label>
            <input
              className="input"
              type="number"
              min={1}
              value={ranking}
              onChange={(e) => setRanking(e.target.value)}
              disabled={!targetCategory?.rankingEnabled}
            />
          </div>
          <div>
            <label className="label">If ranking is taken</label>
            <select className="input" value={conflict} onChange={(e) => setConflict(e.target.value as 'error' | 'swap' | 'displace')}>
              <option value="error">Show conflict warning</option>
              <option value="swap">Swap with current holder</option>
              <option value="displace">Move holder to unranked</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              className="btn-primary w-full"
              disabled={busy !== null || !targetCategory}
              onClick={() =>
                void run(
                  'promote',
                  () =>
                    promoteEsportsTeam(team.id, {
                      targetCategoryId,
                      ranking: targetCategory?.rankingEnabled ? Number(ranking) || null : null,
                      conflict,
                      reason: reason || (targetCategoryId === team.categoryId ? 'Ranking update' : 'Category change'),
                    }),
                  'Team moved / ranked',
                )
              }
            >
              {busy === 'promote' ? 'Applying…' : targetCategoryId === team.categoryId ? 'Apply ranking' : 'Move team'}
            </button>
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Swap ranking with team ID (internal id)</label>
            <div className="flex gap-2">
              <input className="input" value={swapWith} onChange={(e) => setSwapWith(e.target.value)} placeholder="Other team internal id" />
              <button
                className="btn-secondary btn-sm"
                disabled={busy !== null || !swapWith.trim()}
                onClick={() => void run('swap', () => swapEsportsRanking(team.id, swapWith.trim(), reason || 'Ranking swap'), 'Rankings swapped')}
              >
                Swap
              </button>
            </div>
          </div>
          <div className="text-xs text-slate-400 sm:pt-6">
            {targetCategory?.rankingEnabled
              ? `Ranking is unique within ${targetCategory.name}. Choose "Show conflict warning" to be told who holds the position, or swap safely.`
              : 'Normal has no ranking. Moving here clears the team ranking.'}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Teams tab                                                           */
/* ------------------------------------------------------------------ */

function TeamsTab({
  categories,
  onNotice,
  onError,
}: {
  categories: EsportsCategory[];
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState('');
  const [teams, setTeams] = useState<EsportsTeam[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<EsportsTeam | null>(null);
  const [searchMode, setSearchMode] = useState<string>('');
  const [searchExamples] = useState([
    { label: 'Team ID', hint: 'FFX-PHANTOM-7K2', value: 'FFX-' },
    { label: '@username', hint: '@player', value: '@' },
    { label: 'Free Fire UID', hint: '123456789', value: '123456' },
    { label: 'Team name', hint: 'Phantom', value: 'Phantom' },
  ]);

  const load = useCallback(
    async (cursor?: string, append = false) => {
      setLoading(true);
      try {
        const page = await fetchEsportsTeams({ q: q.trim(), categoryId: categoryId || undefined, status: status || undefined, cursor });
        setTeams((current) => (append ? [...current, ...page.teams] : page.teams));
        setTotal(page.total);
        setNextCursor(page.nextCursor);
        setSearchMode(page.searchMode ?? '');
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Could not load teams');
      } finally {
        setLoading(false);
      }
    },
    [q, categoryId, status, onError],
  );

  useEffect(() => {
    const timer = setTimeout(() => void load(), 300);
    return () => clearTimeout(timer);
  }, [load]);

  const refreshSelected = async () => {
    if (!selected) return;
    const page = await fetchEsportsTeams({ q: selected.name });
    const fresh = page.teams.find((t) => t.id === selected.id) ?? null;
    setSelected(fresh);
    await load();
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="card">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <label className="label">Search by team name, Team ID, username, Free Fire UID or IGN</label>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. FFX-PHANTOM-7K2, @player, 123456789" />
          </div>
          <div>
            <label className="label">Category</label>
            <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Status</label>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Active + suspended + banned</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="banned">Banned</option>
              <option value="deleted">Deleted</option>
            </select>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>{loading ? 'Loading…' : `${total} team${total === 1 ? '' : 's'} found`}</span>
          {searchMode ? (
            <span className="badge bg-primary/10 text-primaryBright">MATCHED BY {searchMode.toUpperCase()}</span>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {searchExamples.map((ex) => (
            <button
              key={ex.label}
              className="btn-secondary btn-sm"
              onClick={() => setQ(ex.value)}
              title={ex.hint}
            >
              {ex.label}
            </button>
          ))}
          {q ? (
            <button className="btn-secondary btn-sm" onClick={() => setQ('')}>
              Clear
            </button>
          ) : null}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Multi-option search: team name (contains), permanent Team ID (exact or FFX- prefix), @username, Free Fire
          IGN, or Free Fire UID. Results update automatically.
        </p>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-400">
            <tr>
              <th className="pb-2">Team</th>
              <th className="pb-2">Team ID</th>
              <th className="pb-2">Category</th>
              <th className="pb-2">Rank</th>
              <th className="pb-2">Leader</th>
              <th className="pb-2">Status</th>
              <th className="pb-2">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {teams.map((team) => (
              <tr
                key={team.id}
                className={`cursor-pointer hover:bg-raised ${selected?.id === team.id ? 'bg-raised' : ''}`}
                onClick={() => setSelected(team)}
              >
                <td className="py-2 font-semibold">{team.name}</td>
                <td className="py-2 font-mono text-xs text-primaryBright">{team.teamIdCode}</td>
                <td className="py-2 text-slate-300">{team.categoryName}</td>
                <td className="py-2">{team.ranking ?? '—'}</td>
                <td className="py-2 text-slate-300">{team.leader?.username ? `@${team.leader.username}` : '—'}</td>
                <td className="py-2">
                  <StatusBadge status={team.status} />
                </td>
                <td className="py-2 text-xs text-slate-400">{fmtDate(team.createdAt)}</td>
              </tr>
            ))}
            {teams.length === 0 && !loading ? (
              <tr>
                <td colSpan={7} className="py-4 text-slate-400">
                  No teams match these filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {nextCursor ? (
          <button className="btn-secondary btn-sm mt-3" disabled={loading} onClick={() => void load(nextCursor, true)}>
            Load more
          </button>
        ) : null}
      </div>

      {selected ? (
        <TeamDetail
          key={`${selected.id}-${selected.updatedAt ?? ''}-${selected.status}-${selected.categoryId}-${selected.ranking}-${selected.memberCount}`}
          team={selected}
          categories={categories}
          onClose={() => setSelected(null)}
          onChanged={refreshSelected}
          onNotice={onNotice}
          onError={onError}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ranking & promotion tab                                             */
/* ------------------------------------------------------------------ */

function RankingTab({
  categories,
  onNotice,
  onError,
}: {
  categories: EsportsCategory[];
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [categoryId, setCategoryId] = useState(categories.find((c) => c.rankingEnabled)?.id ?? categories[0]?.id ?? '');
  const [teams, setTeams] = useState<EsportsTeam[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!categoryId) return;
    setLoading(true);
    try {
      const page = await fetchEsportsTeams({ categoryId });
      setTeams(page.teams);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load ranking');
    } finally {
      setLoading(false);
    }
  }, [categoryId, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const category = categories.find((c) => c.id === categoryId) ?? null;

  const move = async (team: EsportsTeam, targetCategoryId: string, ranking: number | null, conflict: 'error' | 'swap' | 'displace') => {
    setBusyId(team.id);
    try {
      await promoteEsportsTeam(team.id, {
        targetCategoryId,
        ranking,
        conflict,
        reason: `${team.categoryName} → ${categories.find((c) => c.id === targetCategoryId)?.name ?? ''}`.trim(),
      });
      onNotice(`${team.name} updated`);
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setBusyId(null);
    }
  };

  const nextCategory = categories.filter((c) => c.isActive && !c.archived && c.id !== categoryId);

  return (
    <div className="mt-4 space-y-4">
      <div className="card">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label">Section</label>
            <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.teamCount ?? 0}/{c.teamLimit ?? '∞'})
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2 sm:pt-6 text-xs text-slate-400">
            {category
              ? `${category.name}: ${category.rankingEnabled ? `ranked 1–${category.rankingLimit ?? '?'}` : 'no ranking'} · limit ${category.teamLimit ?? 'unlimited'} · ${category.teamCount ?? 0} active teams. Use the Teams tab to open a team and promote/demote or change its ranking.`
              : 'Select a section.'}
          </div>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <h2 className="mb-3 text-lg font-bold">{category?.name ?? 'Section'} standings</h2>
        {loading ? (
          <div className="text-slate-400">Loading…</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-400">
              <tr>
                <th className="pb-2">Rank</th>
                <th className="pb-2">Team</th>
                <th className="pb-2">Leader</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Move to</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {teams.map((team) => (
                <tr key={team.id}>
                  <td className="py-2 font-extrabold text-warning">{team.ranking ?? '—'}</td>
                  <td className="py-2 font-semibold">{team.name}</td>
                  <td className="py-2 text-slate-300">{team.leader?.username ? `@${team.leader.username}` : '—'}</td>
                  <td className="py-2">
                    <StatusBadge status={team.status} />
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        className="input w-auto py-1 text-xs"
                        defaultValue=""
                        disabled={busyId !== null || team.status !== 'active'}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!val) return;
                          const target = categories.find((c) => c.id === val);
                          if (!target) return;
                          if (target.rankingEnabled) {
                            const proposed = typeof window !== 'undefined' ? window.prompt(`Ranking in ${target.name} (1–${target.rankingLimit ?? '?'})`, '1') : null;
                            if (proposed === null) {
                              e.target.value = '';
                              return;
                            }
                            const conflict = typeof window !== 'undefined' && window.confirm('If this ranking is taken, swap with the current holder? Press Cancel to abort on conflict.')
                              ? 'swap'
                              : 'error';
                            void move(team, val, Number(proposed) || null, conflict);
                          } else {
                            void move(team, val, null, 'error');
                          }
                          e.target.value = '';
                        }}
                      >
                        <option value="">Choose section…</option>
                        {nextCategory.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      {busyId === team.id ? <span className="text-xs text-slate-400">Saving…</span> : null}
                    </div>
                  </td>
                </tr>
              ))}
              {teams.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-slate-400">
                    No teams in this section yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* History & audit                                                     */
/* ------------------------------------------------------------------ */

function HistoryTab({ onError }: { onError: (msg: string) => void }) {
  const [history, setHistory] = useState<EsportsHistoryEntry[]>([]);
  const [audit, setAudit] = useState<EsportsAuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [h, a] = await Promise.all([fetchEsportsHistory(), fetchEsportsAudit()]);
      setHistory(h);
      setAudit(a);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load history');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mt-4 space-y-4">
      <div className="card overflow-x-auto">
        <h2 className="mb-3 text-lg font-bold">Promotion &amp; demotion history</h2>
        {loading ? (
          <div className="text-slate-400">Loading…</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-400">
              <tr>
                <th className="pb-2">When</th>
                <th className="pb-2">Team</th>
                <th className="pb-2">Category</th>
                <th className="pb-2">Ranking</th>
                <th className="pb-2">Admin</th>
                <th className="pb-2">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="py-2 text-xs text-slate-400">{fmtDate(h.createdAt)}</td>
                  <td className="py-2 font-mono text-xs text-slate-300">{h.teamId}</td>
                  <td className="py-2">
                    {h.previousCategoryName || '—'} → <span className="font-semibold">{h.newCategoryName}</span>
                  </td>
                  <td className="py-2">
                    {h.previousRanking ?? '—'} → {h.newRanking ?? '—'}
                  </td>
                  <td className="py-2 text-xs text-slate-300">{h.adminEmail || h.adminId}</td>
                  <td className="py-2 text-xs text-slate-400">{h.reason || '—'}</td>
                </tr>
              ))}
              {history.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-slate-400">
                    No qualification changes recorded yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        )}
      </div>

      <div className="card overflow-x-auto">
        <h2 className="mb-3 text-lg font-bold">Admin audit log</h2>
        {loading ? (
          <div className="text-slate-400">Loading…</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-400">
              <tr>
                <th className="pb-2">When</th>
                <th className="pb-2">Action</th>
                <th className="pb-2">Team</th>
                <th className="pb-2">Admin</th>
                <th className="pb-2">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {audit.map((log) => (
                <tr key={log.id}>
                  <td className="py-2 text-xs text-slate-400">{fmtDate(log.createdAt)}</td>
                  <td className="py-2 font-semibold">{log.action}</td>
                  <td className="py-2 font-mono text-xs text-slate-300">{log.teamId ?? log.targetId ?? '—'}</td>
                  <td className="py-2 text-xs text-slate-300">{log.adminEmail || log.adminId}</td>
                  <td className="py-2 text-xs text-slate-400">{log.reason || '—'}</td>
                </tr>
              ))}
              {audit.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-slate-400">
                    No admin actions recorded yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Fairness & integrity                                               */
/* ------------------------------------------------------------------ */

function FairnessTab({ onError }: { onError: (msg: string) => void }) {
  const [report, setReport] = useState<{
    issues: {
      type: string;
      severity: 'info' | 'warning' | 'critical';
      message: string;
      teamIds: string[];
      details?: Record<string, unknown>;
    }[];
    checkedAt: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setReport(await fetchEsportsIntegrity());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not run the fairness check');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = (report?.issues ?? []).reduce<Record<string, number>>((acc, issue) => {
    acc[issue.severity] = (acc[issue.severity] ?? 0) + 1;
    return acc;
  }, {});

  const severityStyles: Record<string, string> = {
    critical: 'bg-danger/10 text-danger',
    warning: 'bg-warning/10 text-warning',
    info: 'bg-primary/10 text-primaryBright',
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Fairness &amp; integrity check</h2>
          <p className="text-sm text-slate-400">
            Detects under-filled rosters, duplicate Free Fire UIDs across teams, duplicate names, ranking conflicts
            and categories over their limit.
          </p>
        </div>
        <button className="btn-primary btn-sm" disabled={loading} onClick={() => void load()}>
          {loading ? 'Checking…' : 'Re-run check'}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {(['critical', 'warning', 'info'] as const).map((sev) => (
          <div key={sev} className="card">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{sev}</div>
            <div className="mt-1 text-3xl font-extrabold">{counts[sev] ?? 0}</div>
          </div>
        ))}
      </div>

      <div className="card">
        {loading ? (
          <div className="text-slate-400">Running integrity checks…</div>
        ) : !report || report.issues.length === 0 ? (
          <div className="text-success">All checks passed — no fairness or integrity issues found.</div>
        ) : (
          <div className="space-y-2">
            {report.issues.map((issue, i) => (
              <div
                key={`${issue.type}-${i}`}
                className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border bg-raised p-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`badge ${severityStyles[issue.severity] ?? ''}`}>{issue.severity.toUpperCase()}</span>
                    <span className="text-sm font-semibold">{issue.message}</span>
                  </div>
                  {issue.teamIds.length > 0 ? (
                    <div className="mt-1 font-mono text-xs text-slate-400">{issue.teamIds.join(', ')}</div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
        {report ? (
          <div className="mt-3 text-xs text-slate-500">Last checked: {fmtDate(report.checkedAt)}</div>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function EsportsAdminPage() {
  const [tab, setTab] = useState<Tab>('overview');
  const [dashboard, setDashboard] = useState<EsportsDashboard | null>(null);
  const [categories, setCategories] = useState<EsportsCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setCategories(await fetchEsportsCategories());
  }, []);

  const reloadAll = useCallback(async () => {
    try {
      const [d] = await Promise.all([fetchEsportsDashboard(), loadCategories()]);
      setDashboard(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Esports Teams data');
    }
  }, [loadCategories]);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  const onNotice = (msg: string) => {
    setNotice(msg);
    setError(null);
    void reloadAll();
  };
  const onError = (msg: string) => {
    setError(msg);
    setNotice(null);
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Dashboard' },
    { id: 'teams', label: 'Team Management' },
    { id: 'categories', label: 'Categories' },
    { id: 'ranking', label: 'Promotion & Ranking' },
    { id: 'fairness', label: 'Fairness Check' },
    { id: 'history', label: 'History & Audit' },
    { id: 'settings', label: 'Team Settings' },
  ];

  return (
    <AdminShell>
      <PageHeader
        title="Esports Teams Management"
        subtitle="Teams, categories, ranking, promotions and audit — for the Esports Teams LeaderBoard"
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`btn btn-sm ${tab === t.id ? 'bg-primary text-white' : 'border border-border bg-raised text-slate-300 hover:border-primary'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? <OverviewTab dashboard={dashboard} /> : null}
      {tab === 'teams' ? <TeamsTab categories={categories} onNotice={onNotice} onError={onError} /> : null}
      {tab === 'categories' ? (
        <CategoriesTab categories={categories} onReload={loadCategories} onNotice={onNotice} onError={onError} />
      ) : null}
      {tab === 'ranking' ? <RankingTab categories={categories} onNotice={onNotice} onError={onError} /> : null}
      {tab === 'fairness' ? <FairnessTab onError={onError} /> : null}
      {tab === 'history' ? <HistoryTab onError={onError} /> : null}
      {tab === 'settings' ? <TeamSettingsTab onNotice={onNotice} onError={onError} /> : null}
    </AdminShell>
  );
}