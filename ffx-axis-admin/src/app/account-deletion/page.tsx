'use client';

import { useState } from 'react';

import { apiRequest } from '@/lib/api';

/**
 * Public account-deletion page — Google Play's external web deletion mechanism.
 * A user without access to the app can permanently delete their FFx Axis account
 * and personal data by verifying their email + password here.
 */
export default function AccountDeletionPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!confirmed) {
      setError('Please tick the box to confirm you understand this is permanent.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest<{ deleted: boolean }>('/api/auth/account-deletion-request', {
        method: 'POST',
        authenticated: false,
        body: { email: email.trim().toLowerCase(), password },
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete your account. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="mx-auto flex min-h-screen max-w-lg items-center p-6">
        <div className="card w-full space-y-3 text-center">
          <div className="text-4xl">✅</div>
          <h1 className="text-xl font-extrabold">Account deleted</h1>
          <p className="text-sm text-slate-400">
            Your FFx Axis account and personal data have been permanently deleted. Shared records such as match
            results remain without your personal details. You can create a new account at any time in the app.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-lg items-start p-6">
      <form className="card w-full space-y-4" onSubmit={submit}>
        <div>
          <div className="text-2xl font-extrabold text-primaryBright">FFx Axis — Delete your account</div>
          <p className="mt-1 text-sm text-slate-400">
            Use this page if you cannot open the app. Deleting your account is permanent and cannot be undone.
          </p>
        </div>

        <div className="rounded-lg bg-raised p-3 text-xs text-slate-400">
          <div className="mb-1 font-bold text-slate-200">What will be deleted</div>
          <ul className="list-disc space-y-1 pl-4">
            <li>Your login, profile, game name (IGN), game UID, picture and uploaded media</li>
            <li>Team membership — leadership is transferred to another member if you are the leader</li>
            <li>Match registrations, saved matches and match invitations</li>
            <li>Chats, private messages, call history and notification preferences</li>
            <li>Posts, comments, reports, support tickets and nearby-player location</li>
            <li>Device push tokens and notification settings</li>
          </ul>
          <div className="mt-2">Shared records such as match results are kept without your personal details.</div>
        </div>

        {error ? <div className="rounded-lg bg-danger/10 p-2 text-sm text-danger">{error}</div> : null}

        <div>
          <label className="label" htmlFor="del-email">Account email</label>
          <input
            id="del-email"
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            placeholder="you@example.com"
          />
        </div>
        <div>
          <label className="label" htmlFor="del-password">Password</label>
          <input
            id="del-password"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            placeholder="Current password"
          />
          <p className="mt-1 text-xs text-slate-500">
            Google-only accounts without a password: delete your account from App Settings inside the app.
          </p>
        </div>

        <label className="flex items-start gap-2 text-sm text-slate-300">
          <input
            type="checkbox"
            className="mt-1"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>I understand this permanently deletes my account and personal data.</span>
        </label>

        <button type="submit" className="btn-danger w-full" disabled={busy}>
          {busy ? 'Deleting…' : 'Delete my account permanently'}
        </button>
      </form>
    </div>
  );
}