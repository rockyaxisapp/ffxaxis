import { useCallback, useEffect, useMemo, useState } from 'react';

import { detectDevice, type DetectedDevice } from '../services/deviceInfo';
import {
  fetchCatalog,
  fetchRecommendation,
  loadCachedCatalog,
  loadCachedRecommendation,
} from '../services/sensiService';
import { ApiClientError } from '../services/apiClient';
import type {
  Recommendation,
  SensiCatalog,
  SensiSettings,
  SensitivityPreset,
} from '../types/sensi';

export interface UseSensiResult {
  device: DetectedDevice;
  catalog: SensiCatalog | null;
  recommendation: Recommendation | null;
  settings: SensiSettings | null;
  /** The preset currently displayed (recommended or user-selected). */
  activePreset: SensitivityPreset | null;
  selectedPresetId: string | null;
  selectPreset: (id: string | null) => void;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  offline: boolean;
  refresh: () => void;
}

/** Converts a client-side error into a user-readable message. */
function describeError(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.code === 'network_error') return 'You are offline. Showing saved data.';
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}

/**
 * Loads everything the Sensi screen needs:
 *   1. detect device (local)
 *   2. show cached catalog/recommendation instantly if present (offline friendly)
 *   3. refresh from the backend (authoritative, admin-controlled)
 */
export function useSensi(): UseSensiResult {
  const [device] = useState<DetectedDevice>(() => detectDevice());
  const [catalog, setCatalog] = useState<SensiCatalog | null>(null);
  const [recommendation, setRecommendation] = useState<Recommendation | null>(null);
  const [settings, setSettings] = useState<SensiSettings | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const load = useCallback(async (isRefresh: boolean) => {
    // 1. Instant cache render (offline support) on first load.
    if (!isRefresh) {
      const [cachedCatalog, cachedRecommendation] = await Promise.all([
        loadCachedCatalog(),
        loadCachedRecommendation(),
      ]);
      if (cachedCatalog) setCatalog(cachedCatalog.catalog);
      if (cachedRecommendation) {
        setRecommendation(cachedRecommendation.recommendation);
        setSettings(cachedRecommendation.settings);
      }
    }

    // 2. Refresh from the backend (authoritative, admin-controlled).
    try {
      const [nextCatalog, nextRecommendation] = await Promise.all([
        fetchCatalog(),
        fetchRecommendation(),
      ]);
      setCatalog(nextCatalog);
      setRecommendation(nextRecommendation.recommendation);
      setSettings(nextRecommendation.settings);
      setOffline(false);
      setError(null);
    } catch (err) {
      const isOffline = err instanceof ApiClientError && err.code === 'network_error';
      setOffline(isOffline);
      setError(describeError(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      await load(false);
      if (cancelled) return;
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setError(null);
    void load(true);
  }, [load]);

  const activePreset = useMemo<SensitivityPreset | null>(() => {
    if (!catalog) return recommendation?.preset ?? null;
    if (selectedPresetId) {
      const selected = catalog.presets.find((p) => p.id === selectedPresetId);
      if (selected) return selected;
    }
    return recommendation?.preset ?? null;
  }, [catalog, recommendation, selectedPresetId]);

  return {
    device,
    catalog,
    recommendation,
    settings,
    activePreset,
    selectedPresetId,
    selectPreset: setSelectedPresetId,
    loading,
    refreshing,
    error,
    offline,
    refresh,
  };
}
