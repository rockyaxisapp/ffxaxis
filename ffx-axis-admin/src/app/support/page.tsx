'use client';

import { useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import {
  SUPPORT_CATEGORIES,
  SUPPORT_STATUSES,
  type SupportCategory,
  type SupportPage,
  type SupportReply,
  type SupportReporter,
  type SupportStatus,
  type SupportTicket,
} from '@/lib/support-types';

interface AdminTicketRow {
  ticket: SupportTicket;
  reporter: SupportReporter;
}

function categoryName(category: SupportCategory): string {
  return SUPPORT_CATEGORIES.find((item) => item.value === category)?.label ?? 'Other';
}

function statusName(status: SupportStatus): string {
  return status === 'in_progress' ? 'In progress' : status.charAt(0).toUpperCase() + status.slice(1);
}

function dateLabel(value: string | null): string {
  if (!value) return 'Just now';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently' : date.toLocaleString();
}

function statusClass(status: SupportStatus): string {
  if (status === 'resolved' || status === 'closed') return 'border-success/40 bg-success/10 text-success';
  if (status === 'in_progress') return 'border-primary/40 bg-primary/10 text-primaryBright';
  return 'border-warning/40 bg-warning/10 text-warning';
}

export default function SupportInboxPage() {
  const [rows, setRows] = useState<AdminTicketRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'' | SupportStatus>('');
  const [categoryFilter, setCategoryFilter] = useState<'' | SupportCategory>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [reporter, setReporter] = useState<SupportReporter | null>(null);
  const [replies, setReplies] = useState<SupportReply[]>([]);
  const [replyCursor, setReplyCursor] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const queryString = (nextCursor?: string) => {
    const query = new URLSearchParams({ limit: '20' });
    if (statusFilter) query.set('status', statusFilter);
    if (categoryFilter) query.set('category', categoryFilter);
    if (nextCursor) query.set('cursor', nextCursor);
    return query.toString();
  };

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      try {
        const page = await apiRequest<SupportPage<AdminTicketRow>>(
          '/api/admin/support/tickets?limit=20',
        );
        if (active) {
          setRows(page.items);
          setCursor(page.nextCursor);
          setError(null);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Could not load support requests.');
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const loadFirstPage = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    setCursor(null);
    try {
      const page = await apiRequest<SupportPage<AdminTicketRow>>(
        `/api/admin/support/tickets?${queryString()}`,
      );
      setRows(page.items);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load support requests.');
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await apiRequest<SupportPage<AdminTicketRow>>(
        `/api/admin/support/tickets?${queryString(cursor)}`,
      );
      setRows((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more support requests.');
    } finally {
      setLoadingMore(false);
    }
  };

  const openTicket = async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    setError(null);
    setTicket(null);
    setReporter(null);
    setReplies([]);
    setReplyCursor(null);
    try {
      const [detail, page] = await Promise.all([
        apiRequest<{ ticket: SupportTicket; reporter: SupportReporter }>(
          `/api/admin/support/tickets/${encodeURIComponent(id)}`,
        ),
        apiRequest<SupportPage<SupportReply>>(
          `/api/admin/support/tickets/${encodeURIComponent(id)}/replies?limit=30`,
        ),
      ]);
      setTicket(detail.ticket);
      setReporter(detail.reporter);
      setReplies(page.items);
      setReplyCursor(page.nextCursor);
      setRows((current) => current.map((row) => row.ticket.id === id ? { ...row, ticket: detail.ticket } : row));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open this support request.');
    } finally {
      setDetailLoading(false);
    }
  };

  const loadOlderReplies = async () => {
    if (!ticket || !replyCursor || olderLoading) return;
    setOlderLoading(true);
    setError(null);
    try {
      const page = await apiRequest<SupportPage<SupportReply>>(
        `/api/admin/support/tickets/${encodeURIComponent(ticket.id)}/replies?limit=30&cursor=${encodeURIComponent(replyCursor)}`,
      );
      setReplies((current) => [...page.items, ...current]);
      setReplyCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load older replies.');
    } finally {
      setOlderLoading(false);
    }
  };

  const updateStatus = async (status: SupportStatus) => {
    if (!ticket || status === ticket.status) return;
    setStatusSaving(true);
    setError(null);
    setNotice(null);
    try {
      const data = await apiRequest<{ ticket: SupportTicket }>(
        `/api/admin/support/tickets/${encodeURIComponent(ticket.id)}/status`,
        { method: 'PATCH', body: { status } },
      );
      setTicket(data.ticket);
      setRows((current) => current.map((row) => row.ticket.id === ticket.id ? { ...row, ticket: data.ticket } : row));
      setNotice(`Request marked ${statusName(status).toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update request status.');
    } finally {
      setStatusSaving(false);
    }
  };

  const sendReply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ticket || !replyText.trim()) return;
    setReplySending(true);
    setError(null);
    setNotice(null);
    try {
      const data = await apiRequest<{ reply: SupportReply; ticket: SupportTicket }>(
        `/api/admin/support/tickets/${encodeURIComponent(ticket.id)}/replies`,
        { method: 'POST', body: { body: replyText.trim() } },
      );
      setReplies((current) => [...current, data.reply]);
      setTicket(data.ticket);
      setRows((current) => current.map((row) => row.ticket.id === ticket.id ? { ...row, ticket: data.ticket } : row));
      setReplyText('');
      setNotice('Reply sent to the user.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reply.');
    } finally {
      setReplySending(false);
    }
  };

  const searchTerm = search.trim().toLowerCase();
  const visibleRows = rows.filter(({ ticket: rowTicket, reporter: rowReporter }) => {
    if (!searchTerm) return true;
    return [
      rowTicket.id,
      rowTicket.title,
      rowTicket.description,
      rowReporter.username,
      rowReporter.realName,
      rowReporter.email,
      rowReporter.uid,
    ].some((value) => value.toLowerCase().includes(searchTerm));
  });

  return (
    <AdminShell>
      <PageHeader
        title="Support inbox"
        subtitle="Review user reports, reply in-thread, and track resolution."
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(320px,0.9fr)_minmax(0,1.3fr)]">
        <section className={`card space-y-3 ${selectedId ? 'hidden lg:block' : ''}`}>
          <div className="grid gap-2 sm:grid-cols-2">
            <label>
              <span className="label">Status</span>
              <select className="input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as '' | SupportStatus)}>
                <option value="">All statuses</option>
                {SUPPORT_STATUSES.map((status) => (
                  <option key={status} value={status}>{statusName(status)}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Category</span>
              <select className="input" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as '' | SupportCategory)}>
                <option value="">All categories</option>
                {SUPPORT_CATEGORIES.map((category) => (
                  <option key={category.value} value={category.value}>{category.label}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <input
              className="input min-w-0 flex-1"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Filter loaded requests"
              aria-label="Filter loaded support requests"
            />
            <button type="button" className="btn-secondary" onClick={() => void loadFirstPage()}>
              Apply
            </button>
          </div>

          <div className="max-h-[70vh] space-y-2 overflow-y-auto pr-1">
            {loading ? (
              <div className="p-5 text-center text-sm text-slate-400">Loading support requests…</div>
            ) : visibleRows.length === 0 ? (
              <div className="rounded-lg border border-border p-5 text-center text-sm text-slate-400">
                No matching support requests.
              </div>
            ) : visibleRows.map(({ ticket: rowTicket, reporter: rowReporter }) => (
              <button
                type="button"
                key={rowTicket.id}
                onClick={() => void openTicket(rowTicket.id)}
                className={`w-full rounded-xl border p-3 text-left transition hover:border-primary/50 ${
                  selectedId === rowTicket.id ? 'border-primary bg-primary/10' : 'border-border bg-raised/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold">{rowTicket.title}</div>
                    <div className="mt-1 truncate text-xs text-slate-400">
                      {rowReporter.realName || rowReporter.username || rowReporter.email || rowReporter.uid}
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-bold ${statusClass(rowTicket.status)}`}>
                    {statusName(rowTicket.status)}
                  </span>
                </div>
                <div className="mt-2 line-clamp-2 text-xs text-slate-400">{rowTicket.lastMessagePreview}</div>
                <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
                  <span>{categoryName(rowTicket.category)}</span>
                  <span>{dateLabel(rowTicket.updatedAt)}</span>
                </div>
              </button>
            ))}
          </div>
          {cursor ? (
            <button type="button" className="btn-secondary w-full" onClick={() => void loadMore()} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          ) : null}
        </section>

        <section className={`card min-w-0 space-y-4 ${selectedId ? '' : 'hidden lg:block'}`}>
          {!selectedId ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-2 text-center text-slate-400">
              <span className="text-3xl">🛟</span>
              <p className="font-semibold">Select a request to review the conversation.</p>
            </div>
          ) : detailLoading ? (
            <div className="p-8 text-center text-sm text-slate-400">Loading request…</div>
          ) : ticket && reporter ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <button type="button" className="btn-secondary btn-sm lg:hidden" onClick={() => setSelectedId(null)}>
                    ← Back
                  </button>
                  <div>
                    <h2 className="text-lg font-extrabold">{ticket.title}</h2>
                    <p className="text-xs text-slate-400">
                      {categoryName(ticket.category)} · #{ticket.id} · {dateLabel(ticket.createdAt)}
                    </p>
                  </div>
                </div>
                <label className="min-w-36">
                  <span className="label">Request status</span>
                  <select
                    className="input"
                    value={ticket.status}
                    onChange={(event) => {
                      const status = SUPPORT_STATUSES.find((item) => item === event.target.value);
                      if (status) void updateStatus(status);
                    }}
                    disabled={statusSaving}
                  >
                    {SUPPORT_STATUSES.map((status) => (
                      <option key={status} value={status}>{statusName(status)}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 rounded-xl border border-border bg-raised/40 p-3 sm:grid-cols-2">
                <div>
                  <div className="text-xs font-bold uppercase text-slate-500">Reported by</div>
                  <div className="mt-1 font-bold">{reporter.realName || 'Player'}</div>
                  <div className="text-sm text-slate-400">
                    {reporter.username ? `@${reporter.username}` : reporter.email || reporter.uid}
                  </div>
                  {reporter.email ? <div className="break-all text-xs text-slate-400">{reporter.email}</div> : null}
                  {reporter.photoUrl ? (
                    <a href={reporter.photoUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-primaryBright">
                      View profile photo
                    </a>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  <span className="text-slate-500">UID</span><span className="break-all text-slate-300">{reporter.uid}</span>
                  <span className="text-slate-500">In-game name</span><span className="text-slate-300">{reporter.ign || '—'}</span>
                  <span className="text-slate-500">Game UID</span><span className="text-slate-300">{reporter.gameUid || '—'}</span>
                  <span className="text-slate-500">Region</span><span className="text-slate-300">{reporter.gameRegion || '—'}</span>
                  <span className="text-slate-500">Joined</span><span className="text-slate-300">{dateLabel(reporter.createdAt)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-raised/30 p-3">
                <div className="mb-2 text-xs font-bold uppercase text-slate-500">Original request</div>
                <p className="whitespace-pre-wrap break-words text-sm text-slate-200">{ticket.description}</p>
                {ticket.attachments.length ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {ticket.attachments.map((attachment, index) => (
                      <a
                        key={`${attachment.url}-${index}`}
                        href={attachment.url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-border px-3 py-2 text-xs text-primaryBright hover:bg-raised"
                      >
                        {attachment.type === 'video' ? '▶ ' : '▧ '}
                        {attachment.name}
                      </a>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="rounded-xl border border-border">
                <div className="flex items-center justify-between border-b border-border px-3 py-2">
                  <h3 className="text-sm font-bold">Conversation ({ticket.replyCount} replies)</h3>
                  {replyCursor ? (
                    <button type="button" className="text-xs font-semibold text-primaryBright" onClick={() => void loadOlderReplies()} disabled={olderLoading}>
                      {olderLoading ? 'Loading…' : 'Load older'}
                    </button>
                  ) : null}
                </div>
                <div className="max-h-[38vh] space-y-2 overflow-y-auto p-3">
                  {replies.map((reply) => (
                    <div
                      key={reply.id}
                      className={`max-w-[92%] rounded-xl border p-3 ${
                        reply.authorRole === 'admin'
                          ? 'ml-auto border-primary/30 bg-primary/10'
                          : 'border-border bg-raised/50'
                      }`}
                    >
                      <div className="mb-1 flex justify-between gap-3 text-[10px] text-slate-400">
                        <span className="font-bold">{reply.authorRole === 'admin' ? 'Support team' : reporter.username || 'User'}</span>
                        <span>{dateLabel(reply.createdAt)}</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-sm text-slate-200">{reply.body}</p>
                    </div>
                  ))}
                  {replies.length === 0 ? <p className="py-4 text-center text-xs text-slate-500">No replies yet.</p> : null}
                </div>
              </div>

              <form onSubmit={sendReply} className="space-y-2">
                <label className="label" htmlFor="support-reply">Reply to user</label>
                <textarea
                  id="support-reply"
                  className="input min-h-24 resize-y"
                  value={replyText}
                  onChange={(event) => setReplyText(event.target.value)}
                  maxLength={4000}
                  placeholder="Write a helpful response…"
                  required
                />
                <div className="flex justify-end">
                  <button type="submit" className="btn-primary" disabled={replySending || !replyText.trim()}>
                    {replySending ? 'Sending…' : 'Send reply'}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex items-center gap-3 p-5 text-sm text-slate-400">
              <button type="button" className="btn-secondary btn-sm lg:hidden" onClick={() => setSelectedId(null)}>
                ← Back
              </button>
              <span>Could not load this request. Return to the inbox and try again.</span>
            </div>
          )}
        </section>
      </div>
    </AdminShell>
  );
}
