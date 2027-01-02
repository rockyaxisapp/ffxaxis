'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useAdminAuth } from '@/lib/auth-context';

const NAV: { href: string; label: string; icon: string }[] = [
  { href: '/', label: 'Dashboard', icon: '▦' },
  { href: '/devices', label: 'Device & DPI', icon: '📱' },
  { href: '/sensitivity', label: 'Sensitivity', icon: '🎯' },
  { href: '/custom-huds', label: 'Custom HUDs', icon: '🎮' },
  { href: '/store', label: 'Store', icon: '🛒' },
  { href: '/community', label: 'Community', icon: '📢' },
  { href: '/join-us', label: 'Join Us Links', icon: '🔗' },
  { href: '/community/comments', label: 'Comments', icon: '💬' },
  { href: '/community/creators', label: 'Creators', icon: '⭐' },
  { href: '/community/notifications', label: 'Notifications', icon: '🔔' },
  { href: '/esports', label: 'Esports Teams', icon: '🏆' },
  { href: '/matches', label: 'Esports Matches', icon: '📅' },
  { href: '/creator-matches', label: 'Creators Matches', icon: '🎬' },
  { href: '/creator-matches/form', label: 'Creator Form Builder', icon: '🧱' },
  { href: '/support', label: 'Support Inbox', icon: '🛟' },
  { href: '/overrides', label: 'Overrides', icon: '🧩' },
  { href: '/chats', label: 'Chats', icon: '💬' },
  { href: '/chats/groups', label: 'Group Management', icon: '👥' },
  { href: '/advanced-groups', label: 'Advanced Groups', icon: '🛡️' },
  { href: '/activity', label: 'Activity', icon: '📋' },
  { href: '/users', label: 'Users & Deletion', icon: '👤' },
  { href: '/admin-roles', label: 'Admin Roles', icon: '🛡️' },
  { href: '/punishments', label: 'Team Punishments', icon: '⛔' },
  { href: '/app-releases', label: 'APK Releases', icon: '📦' },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { profile, signOut, loading } = useAdminAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-slate-400">Checking session…</div>;
  }

  if (!profile) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <LoginCard />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside
        className={`fixed inset-y-0 left-0 z-20 w-60 border-r border-border bg-surface p-4 transition-transform md:static md:translate-x-0 ${menuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
      >
        <div className="mb-6 px-2">
          <div className="text-lg font-extrabold text-primaryBright">FFx Axis</div>
          <div className="text-xs text-slate-400">Admin Console</div>
        </div>
        <nav className="space-y-1">
          {NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold ${active ? 'bg-primary text-white' : 'text-slate-300 hover:bg-raised'
                  }`}
              >
                <span>{item.icon}</span>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="absolute bottom-4 left-4 right-4">
          <div className="mb-2 truncate px-2 text-xs text-slate-400">{profile.email}</div>
          <button className="btn-secondary w-full" onClick={signOut}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex-1">
        <header className="flex items-center justify-between border-b border-border px-4 py-3 md:hidden">
          <button className="btn-secondary btn-sm" onClick={() => setMenuOpen((v) => !v)}>
            ☰ Menu
          </button>
          <span className="font-bold text-primaryBright">FFx Axis Admin</span>
        </header>
        <main className="mx-auto max-w-6xl p-5">{children}</main>
      </div>
    </div>
  );
}

function LoginCard() {
  const { signIn, error } = useAdminAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLocalError(null);
    try {
      await signIn(email, password);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="card w-full max-w-sm space-y-4">
      <div>
        <div className="text-2xl font-extrabold text-primaryBright">FFx Axis Admin</div>
        <div className="text-sm text-slate-400">Sign in with an admin account</div>
      </div>
      {error ? <div className="rounded-lg bg-danger/10 p-2 text-sm text-danger">{error}</div> : null}
      {localError ? <div className="rounded-lg bg-danger/10 p-2 text-sm text-danger">{localError}</div> : null}
      <div>
        <label className="label">Email</label>
        <input
          className="input"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
        />
      </div>
      <div>
        <label className="label">Password</label>
        <input
          className="input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
        />
      </div>
      <button type="submit" className="btn-primary w-full" disabled={loading}>
        {loading ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold">{title}</h1>
        {subtitle ? <p className="text-sm text-slate-400">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'error' | 'success'; children: ReactNode }) {
  const styles =
    kind === 'error'
      ? 'bg-danger/10 text-danger'
      : kind === 'success'
        ? 'bg-success/10 text-success'
        : 'bg-primary/10 text-primaryBright';
  return <div className={`rounded-lg p-3 text-sm ${styles}`}>{children}</div>;
}
