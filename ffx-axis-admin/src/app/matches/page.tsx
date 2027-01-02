'use client';

import { useCallback, useEffect, useState } from 'react';

import { AdminShell, Notice, PageHeader } from '@/lib/components';
import {
  createMatch,
  decideDispute,
  fetchDisputes,
  fetchMatchDashboard,
  fetchMatchList,
  runMatchMaintenance,
  setCreatorMatchPermission,
} from '@/lib/match-api';
import type { AdminMatch, MatchDashboardData, MatchDispute } from '@/lib/match-api';
import { MatchAdminDetail } from './MatchAdminDetail';
import { MatchForm } from './MatchForm';
import { MatchCategoriesPanel, MatchGeneralSettingsPanel, MatchSettingsPanel } from './MatchConfigPanels';
import { MatchReportsPanel } from './MatchReportsPanel';
import { MatchCredentialsPanel } from './MatchCredentialsPanel';
import { CompetitiveMatchesPanel, CompetitionTypesPanel } from './CompetitiveMatchesPanels';
import { buildPayload, emptyForm, useMatchConfigData, type MatchFormState } from './match-form';
import { CreatorMatchesManagementPanel } from '../creator-matches/CreatorMatchesManagementPanel';
import { CreatorMatchFormBuilderPanel } from '../creator-matches/form/CreatorMatchFormBuilderPanel';

type Tab = 'dashboard' | 'matches' | 'competitive' | 'create' | 'creatorMatches' | 'creatorForm' | 'credentials' | 'reports' | 'categories' | 'competitionTypes' | 'settings' | 'fields' | 'disputes';
type TabGroup = 'matches' | 'creators' | 'configuration' | 'operations';

const TAB_GROUPS: { id: TabGroup; label: string; description: string; defaultTab: Tab; tabs: { id: Tab; label: string }[] }[] = [
  {
    id: 'matches',
    label: 'Matches',
    description: 'View, create, and manage every match from the shared match system.',
    defaultTab: 'dashboard',
    tabs: [
      { id: 'dashboard', label: 'Overview' },
      { id: 'matches', label: 'All Matches' },
      { id: 'competitive', label: 'Competitive Matches' },
      { id: 'create', label: 'Create Admin Match' },
    ],
  },
  {
    id: 'creators',
    label: 'Creator Controls',
    description: 'Manage creator-hosted matches, creator permissions, and the creator-facing form.',
    defaultTab: 'creatorMatches',
    tabs: [
      { id: 'creatorMatches', label: 'Creator Match Management' },
      { id: 'creatorForm', label: 'Creator Form Builder' },
    ],
  },
  {
    id: 'configuration',
    label: 'Configuration',
    description: 'Manage shared match fields, categories, and competition options.',
    defaultTab: 'competitionTypes',
    tabs: [
      { id: 'competitionTypes', label: 'Competition Types' },
      { id: 'categories', label: 'Match Categories' },
      { id: 'settings', label: 'Match Settings' },
      { id: 'fields', label: 'Shared Field Definitions' },
    ],
  },
  {
    id: 'operations',
    label: 'Operations & Moderation',
    description: 'Manage room credentials, reports, and match disputes.',
    defaultTab: 'credentials',
    tabs: [
      { id: 'credentials', label: 'Room Credentials' },
      { id: 'reports', label: 'Reports & Moderation' },
      { id: 'disputes', label: 'Disputes' },
    ],
  },
];

function groupForTab(tab: Tab): TabGroup {
  return TAB_GROUPS.find((group) => group.tabs.some((item) => item.id === tab))?.id ?? 'matches';
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === 'active' || status === 'success'
      ? 'bg-success/10 text-success'
      : status === 'playing' || status === 'draft'
        ? 'bg-primary/10 text-primaryBright'
        : status === 'expired' || status === 'open'
          ? 'bg-warning/10 text-warning'
          : 'bg-danger/10 text-danger';
  return <span className={`badge ${cls}`}>{status.toUpperCase()}</span>;
}

export default function MatchesAdminPage() {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [dashboard, setDashboard] = useState<MatchDashboardData | null>(null);
  const [matches, setMatches] = useState<AdminMatch[]>([]);
  const [total, setTotal] = useState(0);
  const [filterStatus, setFilterStatus] = useState('');
  const [filterClassification, setFilterClassification] = useState('');
  const [filterQ, setFilterQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [permissionBusyUid, setPermissionBusyUid] = useState<string | null>(null);
  const [creatorPermissionOverrides, setCreatorPermissionOverrides] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<MatchFormState>(emptyForm());
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [disputes, setDisputes] = useState<MatchDispute[]>([]);

  const { catalogs, definitions, categories, reload: reloadConfig } = useMatchConfigData();

  const loadDashboard = useCallback(async () => {
    try {
      setDashboard(await fetchMatchDashboard());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load dashboard');
    }
  }, []);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchMatchList({
        status: filterStatus || undefined,
        classification: (filterClassification || undefined) as AdminMatch['classification'],
        q: filterQ.trim() || undefined,
      });
      setMatches(data.matches);
      setTotal(data.total);
      setNextCursor(data.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load matches');
    } finally {
      setLoading(false);
    }
  }, [filterStatus, filterClassification, filterQ]);

  const onNotice = (msg: string) => {
    setNotice(msg);
    setError(null);
    void loadDashboard();
  };
  const onError = (msg: string) => {
    setError(msg);
    setNotice(null);
  };

  const loadMoreMatches = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await fetchMatchList({
        status: filterStatus || undefined,
        classification: (filterClassification || undefined) as AdminMatch['classification'],
        q: filterQ.trim() || undefined,
        cursor: nextCursor,
      });
      setMatches((current) => [...current, ...data.matches]);
      setNextCursor(data.nextCursor);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load more matches');
    } finally {
      setLoadingMore(false);
    }
  };

  const setCreatorAccess = async (uid: string, allowed: boolean, creatorName?: string) => {
    if (!allowed && typeof window !== 'undefined' && !window.confirm(`Block ${creatorName || uid} from creating future matches? Existing matches will remain unchanged.`)) return;
    setPermissionBusyUid(uid);
    try {
      await setCreatorMatchPermission(uid, allowed);
      setCreatorPermissionOverrides((current) => ({ ...current, [uid]: allowed }));
      onNotice(`Creator match creation ${allowed ? 'allowed' : 'blocked'} for ${creatorName || uid}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update creator access');
    } finally {
      setPermissionBusyUid(null);
    }
  };

  const loadDisputes = useCallback(async () => {
    try {
      setDisputes(await fetchDisputes());
    } catch {
      // handled when viewing the tab
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const section = new URLSearchParams(window.location.search).get('section');
    if (section === 'creator-matches') setTab('creatorMatches');
    if (section === 'creator-form') setTab('creatorForm');
  }, []);

  useEffect(() => {
    if (tab === 'matches') {
      const t = setTimeout(() => void loadMatches(), 250);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [tab, loadMatches]);

  useEffect(() => {
    if (tab === 'disputes') void loadDisputes();
  }, [tab, loadDisputes]);

  const publishNewMatch = async () => {
    if (form.title.trim().length < 3) {
      onError('Match title must be at least 3 characters');
      return;
    }
    setCreating(true);
    try {
      const match = await createMatch(buildPayload(form));
      onNotice(`Match created (${match.status})`);
      setForm(emptyForm());
      setSelectedId(match.id);
      setTab('matches');
      await loadMatches();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create match');
    } finally {
      setCreating(false);
    }
  };

  const activeGroup = groupForTab(tab);
  const activeTabGroup = TAB_GROUPS.find((group) => group.id === activeGroup)!;
  const selectTab = (nextTab: Tab) => {
    setTab(nextTab);
    if (nextTab !== 'matches') setSelectedId(null);
    const url = new URL(window.location.href);
    if (nextTab === 'creatorMatches') url.searchParams.set('section', 'creator-matches');
    else if (nextTab === 'creatorForm') url.searchParams.set('section', 'creator-form');
    else url.searchParams.delete('section');
    window.history.replaceState(null, '', url);
  };

  return (
    <AdminShell>
      <PageHeader
        title="Matches Management"
        subtitle="One workspace for admin and creator matches, form controls, configuration, and match operations."
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {TAB_GROUPS.map((group) => (
          <button
            key={group.id}
            onClick={() => {
              selectTab(group.defaultTab);
            }}
            className={`rounded-lg border p-3 text-left transition ${activeGroup === group.id ? 'border-primary bg-primary/10' : 'border-border bg-raised hover:border-primary'}`}
          >
            <span className={`block text-sm font-bold ${activeGroup === group.id ? 'text-primaryBright' : 'text-slate-200'}`}>{group.label}</span>
            <span className="mt-1 block text-xs text-slate-400">{group.description}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-b border-border pb-3">
        {activeTabGroup.tabs.map((item) => (
          <button
            key={item.id}
            onClick={() => selectTab(item.id)}
            className={`btn btn-sm ${tab === item.id ? 'bg-primary text-white' : 'border border-border bg-raised text-slate-300 hover:border-primary'}`}
          >
            {item.label}
          </button>
        ))}
        <button
          className="btn-secondary btn-sm sm:ml-auto"
          onClick={async () => {
            try {
              const res = await runMatchMaintenance();
              onNotice(`Maintenance ran: ${res.expiredMatches} expired matches, ${res.releasedCredentials} credential releases`);
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Maintenance failed');
            }
          }}
        >
          Run scheduled maintenance
        </button>
      </div>

      {tab === 'dashboard' ? (
        <div className="mt-4 space-y-4">
          {dashboard ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(
                  [
                    ['Total matches', dashboard.totalMatches],
                    ['Active', dashboard.active],
                    ['Playing', dashboard.playing],
                    ['Success', dashboard.success],
                    ['Expired', dashboard.expired],
                    ['Draft', dashboard.draft],
                    ['Cancelled', dashboard.cancelled],
                    ['Registrations', dashboard.totalRegistrations],
                    ['Registered players', dashboard.totalRegisteredPlayers],
                    ['Pending reports', dashboard.pendingReports],
                    ['Open disputes', dashboard.pendingDisputes],
                    ['Published results', dashboard.publishedResults],
                  ] as [string, number][]
                ).map(([label, value]) => (
                  <div key={label} className="card">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</div>
                    <div className="mt-1 text-3xl font-extrabold text-primaryBright">{value}</div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="text-slate-400">Loading dashboard…</div>
          )}
        </div>
      ) : null}

      {tab === 'matches' ? (
        selectedId ? (
          <MatchAdminDetail
            matchId={selectedId}
            catalogs={catalogs}
            definitions={definitions}
            categories={categories}
            onNotice={onNotice}
            onError={onError}
            onChanged={() => void loadMatches()}
            onBack={() => setSelectedId(null)}
          />
        ) : (
          <div className="mt-4 space-y-4">
            <div className="card">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="label">Search</label>
                  <input className="input" value={filterQ} onChange={(e) => setFilterQ(e.target.value)} placeholder="Title, category, creator, or organizer" />
                </div>
                <div>
                  <label className="label">Match type</label>
                  <select className="input" value={filterClassification} onChange={(e) => setFilterClassification(e.target.value)}>
                    <option value="">All match types</option>
                    <option value="esports">eSports</option>
                    <option value="competitive">Competitive</option>
                    <option value="creator">Creator-hosted</option>
                  </select>
                </div>
                <div>
                  <label className="label">Status</label>
                  <select className="input" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
                    <option value="">All (non-archived)</option>
                    {['draft', 'active', 'playing', 'expired', 'success', 'cancelled', 'archived'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>{loading ? 'Loading matches…' : `Showing ${matches.length} of ${total} matches`}</span>
                {filterClassification === 'creator' ? <span>Creator access controls affect future match creation only.</span> : null}
              </div>
            </div>
            <div className="card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-slate-400">
                  <tr>
                    <th className="pb-2">Title</th>
                    <th className="pb-2">Type</th>
                    <th className="pb-2">Category</th>
                    <th className="pb-2">Owner / Creator</th>
                    <th className="pb-2">Status</th>
                    <th className="pb-2">Registrations</th>
                    <th className="pb-2">Schedule</th>
                    <th className="pb-2">Result</th>
                    <th className="pb-2">Creator permissions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {matches.map((m) => (
                    <tr key={m.id} className="cursor-pointer hover:bg-raised" onClick={() => setSelectedId(m.id)}>
                      <td className="py-2 font-semibold">{m.title}</td>
                      <td className="py-2"><span className="badge">{m.classification === 'creator' ? 'Creator' : m.classification === 'competitive' ? 'Competitive' : 'eSports'}</span></td>
                      <td className="py-2 text-slate-300">{m.categoryName}</td>
                      <td className="py-2 text-xs text-slate-300">
                        {m.classification === 'creator' ? (
                          <span title={m.ownerUid}>{m.creatorName || m.ownerUid || 'Creator'}</span>
                        ) : (
                          m.organizer?.name || '—'
                        )}
                      </td>
                      <td className="py-2">
                        <StatusBadge status={m.status} />
                      </td>
                      <td className="py-2">
                        {m.registeredTeams} teams · {m.registeredPlayers} players
                      </td>
                      <td className="py-2 text-xs text-slate-400">
                        {m.schedule?.matchDate ? `${m.schedule.matchDate.slice(0, 10)} ${m.schedule.startTime}` : '—'}
                      </td>
                      <td className="py-2 text-xs">{m.winner ? <span className="badge bg-warning/10 text-warning">WINNER PUBLISHED</span> : '—'}</td>
                      <td className="py-2" onClick={(event) => event.stopPropagation()}>
                        {m.classification === 'creator' && m.ownerUid ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {creatorPermissionOverrides[m.ownerUid] === false ? (
                              <span className="badge bg-danger/10 text-danger">Creation blocked</span>
                            ) : creatorPermissionOverrides[m.ownerUid] === true ? (
                              <span className="badge bg-success/10 text-success">Creation allowed</span>
                            ) : null}
                            <button
                              className="btn-danger btn-sm"
                              disabled={permissionBusyUid === m.ownerUid || creatorPermissionOverrides[m.ownerUid] === false}
                              onClick={() => void setCreatorAccess(m.ownerUid!, false, m.creatorName)}
                            >
                              Block future
                            </button>
                            <button
                              className="btn-secondary btn-sm"
                              disabled={permissionBusyUid === m.ownerUid || creatorPermissionOverrides[m.ownerUid] === true}
                              onClick={() => void setCreatorAccess(m.ownerUid!, true, m.creatorName)}
                            >
                              Allow future
                            </button>
                          </div>
                        ) : '—'}
                      </td>
                    </tr>
                  ))}
                  {matches.length === 0 && !loading ? (
                    <tr>
                      <td colSpan={9} className="py-4 text-slate-400">
                        No matches found. Create your first match from the Create Match tab.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
              {nextCursor ? (
                <div className="mt-4 flex justify-center">
                  <button className="btn-secondary" disabled={loadingMore} onClick={() => void loadMoreMatches()}>
                    {loadingMore ? 'Loading…' : `Load more matches (${matches.length} of ${total})`}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        )
      ) : null}

      {tab === 'create' ? (
        <div className="mt-4 space-y-4">
          <div className="card flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Create Match</h2>
              <p className="text-xs text-slate-400">Fill only the fields you need — every section is optional. Default status is draft so you can preview before publishing.</p>
            </div>
            <div className="flex gap-2">
              <button className="btn-secondary btn-sm" onClick={() => setForm(emptyForm())}>
                Reset form
              </button>
              <button className="btn-primary" disabled={creating} onClick={() => void publishNewMatch()}>
                {creating ? 'Creating…' : 'Create match'}
              </button>
            </div>
          </div>
          <MatchForm form={form} setForm={setForm} catalogs={catalogs} definitions={definitions} categories={categories} />
          <div className="flex justify-end">
            <button className="btn-primary" disabled={creating} onClick={() => void publishNewMatch()}>
              {creating ? 'Creating…' : 'Create match'}
            </button>
          </div>
        </div>
      ) : null}

      {tab === 'competitive' ? <CompetitiveMatchesPanel onNotice={onNotice} onError={onError} onOpenMatch={(id) => { setSelectedId(id); setTab('matches'); }} /> : null}
      {tab === 'creatorMatches' ? <CreatorMatchesManagementPanel /> : null}
      {tab === 'creatorForm' ? <CreatorMatchFormBuilderPanel /> : null}
      {tab === 'competitionTypes' ? <CompetitionTypesPanel onNotice={onNotice} onError={onError} /> : null}

      {tab === 'credentials' ? <MatchCredentialsPanel onNotice={onNotice} onError={onError} /> : null}

      {tab === 'reports' ? <MatchReportsPanel onError={onError} onNotice={onNotice} /> : null}

      {tab === 'categories' ? (
        <MatchCategoriesPanel
          onNotice={(m) => {
            onNotice(m);
            void reloadConfig();
          }}
          onError={onError}
        />
      ) : null}

      {tab === 'settings' ? <MatchGeneralSettingsPanel onNotice={onNotice} onError={onError} /> : null}
      {tab === 'fields' ? <MatchSettingsPanel onNotice={onNotice} onError={onError} /> : null}

      {tab === 'disputes' ? (
        <div className="mt-4 card">
          <h2 className="mb-3 text-lg font-bold">Disputes</h2>
          {disputes.length === 0 ? (
            <div className="text-sm text-slate-400">No disputes submitted.</div>
          ) : (
            <div className="space-y-2">
              {disputes.map((d) => (
                <div key={d.id} className="rounded-lg border border-border bg-raised p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={d.status} />
                    <span className="font-semibold">{d.title}</span>
                    <span className="text-xs text-slate-400">
                      by {d.teamName || d.submittedByName} · match {d.matchId}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-300">{d.description}</p>
                  {d.evidence.length > 0 ? (
                    <div className="mt-1 flex gap-2">
                      {d.evidence.map((e, i) => (
                        <a key={i} href={e.url} target="_blank" rel="noreferrer" className="badge bg-primary/10 text-primaryBright underline">
                          evidence {i + 1}
                        </a>
                      ))}
                    </div>
                  ) : null}
                  {d.status === 'open' ? (
                    <div className="mt-2 flex gap-2">
                      <button
                        className="btn-danger btn-sm"
                        onClick={async () => {
                          try {
                            await decideDispute(d.id, 'rejected', 'Rejected by admin');
                            onNotice('Dispute rejected');
                            await loadDisputes();
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Failed');
                          }
                        }}
                      >
                        Reject
                      </button>
                      <button
                        className="btn-primary btn-sm"
                        onClick={async () => {
                          if (typeof window !== 'undefined' && window.confirm('Accept this dispute? The result will be marked disputed.')) {
                            try {
                              await decideDispute(d.id, 'accepted', 'Accepted by admin');
                              onNotice('Dispute accepted');
                              await loadDisputes();
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Failed');
                            }
                          }
                        }}
                      >
                        Accept
                      </button>
                    </div>
                  ) : (
                    <div className="mt-1 text-xs text-slate-400">Decision: {d.decision || d.status}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </AdminShell>
  );
}