import { useCallback, useEffect, useMemo, useState } from 'react';

import { ApiClientError } from '../services/apiClient';
import { fetchAnnouncements } from '../services/communityService';
import type {
  Announcement,
  CommunityCategory,
  CommunitySettings,
} from '../types/community';

export interface UseCommunityResult {
  announcements: Announcement[];
  featured: Announcement[];
  pinned: Announcement[];
  categories: CommunityCategory[];
  settings: CommunitySettings | null;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  error: string | null;
  search: string;
  setSearch: (value: string) => void;
  category: string | null;
  setCategory: (id: string | null) => void;
  refresh: () => void;
  loadMore: () => void;
  hasMore: boolean;
}

function describeError(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.code === 'network_error') return 'You are offline. Check your connection and try again.';
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Could not load notices.';
}

/** Loads the official notices feed with search, category filter and paging. */
export function useCommunity(): UseCommunityResult {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [categories, setCategories] = useState<CommunityCategory[]>([]);
  const [settings, setSettings] = useState<CommunitySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);

  const load = useCallback(
    async (mode: 'initial' | 'refresh') => {
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const page = await fetchAnnouncements({
          category: category ?? undefined,
          search: search.trim() || undefined,
          limit: 20,
        }, mode === 'refresh');
        setAnnouncements(page.announcements);
        setCategories(page.categories);
        setSettings(page.settings);
        setCursor(page.nextCursor);
      } catch (err) {
        setError(describeError(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [category, search],
  );

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      // Debounce search typing slightly so we do not hit the API per keystroke.
      await new Promise((resolve) => setTimeout(resolve, search ? 350 : 0));
      if (cancelled) return;
      await load('initial');
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [load, search]);

  const refresh = useCallback(() => {
    void load('refresh');
  }, [load]);

  const loadMore = useCallback(() => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    fetchAnnouncements({
      category: category ?? undefined,
      search: search.trim() || undefined,
      cursor,
      limit: 20,
    })
      .then((page) => {
        setAnnouncements((prev) => [...prev, ...page.announcements]);
        setCursor(page.nextCursor);
      })
      .catch((err) => setError(describeError(err)))
      .finally(() => setLoadingMore(false));
  }, [cursor, loadingMore, category, search]);

  const featured = useMemo(
    () => announcements.filter((a) => a.isFeatured && !a.isPinned),
    [announcements],
  );
  const pinned = useMemo(() => announcements.filter((a) => a.isPinned), [announcements]);

  return {
    announcements,
    featured,
    pinned,
    categories,
    settings,
    loading,
    refreshing,
    loadingMore,
    error,
    search,
    setSearch,
    category,
    setCategory,
    refresh,
    loadMore,
    hasMore: Boolean(cursor),
  };
}
