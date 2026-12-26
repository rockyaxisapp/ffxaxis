'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { ApiError, apiRequest, getToken, setToken } from './api';
import type { Profile } from './types';

interface AdminSession {
  sessionToken: string;
  sessionExpiresInMs: number;
  user: Profile & { role?: string };
}

interface AuthContextValue {
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setProfile(null);
      setLoading(false);
      return;
    }
    try {
      // /api/admin/me verifies the session AND the admin role on the backend.
      const data = await apiRequest<Profile>('/api/admin/me');
      setProfile(data);
      setError(null);
    } catch (err) {
      setToken(null);
      setProfile(null);
      if (err instanceof ApiError && err.status === 403) {
        setError('This account does not have admin access.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      setError(null);
      const session = await apiRequest<AdminSession>('/api/auth/login', {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), password },
        authenticated: false,
      });
      setToken(session.sessionToken);

      // Verify admin privileges before treating the login as successful.
      try {
        const me = await apiRequest<Profile>('/api/admin/me');
        setProfile(me);
      } catch (err) {
        setToken(null);
        if (err instanceof ApiError && err.status === 403) {
          throw new Error('This account does not have admin access.');
        }
        throw err;
      }
    },
    [],
  );

  const signOut = useCallback(() => {
    void apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setToken(null);
    setProfile(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ profile, loading, error, signIn, signOut, refresh: loadProfile }),
    [profile, loading, error, signIn, signOut, loadProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAdminAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used inside <AdminAuthProvider>');
  return ctx;
}
