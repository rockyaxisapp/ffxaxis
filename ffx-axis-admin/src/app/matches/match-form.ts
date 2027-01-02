'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { fetchMatchConfig, fetchMatchCategories } from '@/lib/match-api';
import type { AdminMatch, MatchCategory, MatchConfigData, MatchDefinitions, MatchFieldDefinition, MatchOptionCatalog, MatchSection } from '@/lib/match-api';

export const DEFAULT_CONFIG: MatchConfigData = {
  gameMode: { value: 'battle_royale', custom: '' },
  maps: [],
  team: { mode: 'squad', customMode: '', players: 4, minLevel: null, spectators: null, presetMode: 'classic' },
  gameplay: { movementSpeed: null, hp: null, jumpHeight: null, ep: null, revival: null, supplyGadget: null, ammoLimit: null },
  rules: { warChest: null, loadout: null, friendlyFire: null, headshot: null, gunAttributes: null, genericEnemyOutfit: null, inGameMission: null, preciseAim: null, inMatchQuests: null },
  characterSkills: null,
  voice: null,
  environment: null,
  event: { eventGameplay: null, airdrop: null, quitOutPenalty: null, zoneShrinkSpeed: null, vehicles: null, outOfZoneDamage: null, highTierLootZone: null, movingSafeZone: null, deathSpectate: null, switchPositions: null, blockEmulators: null },
};

export interface MatchFormState {
  title: string;
  description: string;
  coverImageUrl: string;
  galleryUrls: string[];
  videoUrl: string;
  categoryId: string;
  categoryName: string;
  organizerKind: 'default' | 'custom';
  organizerName: string;
  organizerDescription: string;
  organizerImage: string;
  organizerWebsite: string;
  organizerSocial: { platform: string; title: string; url: string }[];
  organizerButtons: { title: string; url: string }[];
  buttons: { title: string; url: string; icon: string; visible: boolean }[];
  socialLinks: { platform: string; title: string; url: string; icon: string; visible: boolean }[];
  matchDate: string;
  startTime: string;
  endTime: string;
  timezone: string;
  config: MatchConfigData;
  customValues: Record<string, unknown>;
  eligibility: AdminMatch['eligibility'];
  capacity: AdminMatch['capacity'];
  rulesText: string;
  competitionType: string;
  classification: 'esports' | 'competitive';
  visibility: 'public' | 'private' | 'hidden' | 'invite_only';
  registrationType: 'team' | 'individual';
  approvalMode: 'auto' | 'manual';
  maxPlayers: number | null;
  featured: boolean;
  registrationEnabled: boolean;
  status: AdminMatch['status'];
}

export function emptyForm(): MatchFormState {
  return {
    title: '',
    description: '',
    coverImageUrl: '',
    galleryUrls: [],
    videoUrl: '',
    categoryId: 'normal',
    categoryName: '',
    organizerKind: 'default',
    organizerName: '',
    organizerDescription: '',
    organizerImage: '',
    organizerWebsite: '',
    organizerSocial: [],
    organizerButtons: [],
    buttons: [],
    socialLinks: [],
    matchDate: '',
    startTime: '',
    endTime: '',
    timezone: 'Asia/Kathmandu',
    config: JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as MatchConfigData,
    customValues: {},
    eligibility: {
      categoryIds: [],
      allTeams: true,
      allowlistTeamIds: [],
      blocklistTeamIds: [],
      overrideTeamIds: [],
      minTeamRanking: null,
      maxTeamRanking: null,
      minTeamMembers: null,
      maxTeamMembers: null,
      requireFreeFireProfile: true,
      customRequirements: '',
    },
    capacity: {
      unlimitedRegistrations: true,
      maxRegisteredTeams: null,
      roomCapacity: null,
      waitlist: false,
      registrationOpensAt: null,
      registrationClosesAt: null,
      allowCancel: true,
    },
    rulesText: '',
    competitionType: 'esports',
    classification: 'esports',
    visibility: 'public',
    registrationType: 'team',
    approvalMode: 'auto',
    maxPlayers: null,
    featured: false,
    registrationEnabled: true,
    status: 'draft',
  };
}

export function formFromMatch(match: AdminMatch): MatchFormState {
  return {
    title: match.title,
    description: match.description,
    coverImageUrl: match.coverImageUrl,
    galleryUrls: match.galleryUrls ?? [],
    videoUrl: match.videoUrl,
    categoryId: match.categoryId,
    categoryName: match.categoryId === 'custom' ? match.categoryName : '',
    organizerKind: match.organizer?.kind === 'custom' ? 'custom' : 'default',
    organizerName: match.organizer?.name ?? '',
    organizerDescription: match.organizer?.description ?? '',
    organizerImage: match.organizer?.profileImageUrl ?? '',
    organizerWebsite: match.organizer?.website ?? '',
    organizerSocial: (match.organizer?.socialLinks ?? []).map((l) => ({ platform: l.platform, title: l.title, url: l.url })),
    organizerButtons: (match.organizer?.buttons ?? []).map((b) => ({ title: b.title, url: b.url })),
    buttons: (match.buttons ?? []).map((b, i) => ({ title: b.title, url: b.url, icon: b.icon ?? '', visible: b.visible !== false })),
    socialLinks: (match.socialLinks ?? []).map((l) => ({ platform: l.platform, title: l.title, url: l.url, icon: l.icon ?? '', visible: l.visible !== false })),
    matchDate: match.schedule?.matchDate ? match.schedule.matchDate.slice(0, 10) : '',
    startTime: match.schedule?.startTime ?? '',
    endTime: match.schedule?.endTime ?? '',
    timezone: match.schedule?.timezone ?? 'Asia/Kathmandu',
    config: mergeConfig(match.config),
    customValues: match.customValues ?? {},
    eligibility: { ...emptyForm().eligibility, ...(match.eligibility ?? {}) },
    capacity: { ...emptyForm().capacity, ...(match.capacity ?? {}) },
    rulesText: match.rulesText,
    competitionType: match.competitionType || 'esports',
    classification: match.classification === 'esports' || match.competitionType === 'esports' ? 'esports' : 'competitive',
    visibility: match.visibility ?? 'public',
    registrationType: match.registrationType ?? 'team',
    approvalMode: match.approvalMode ?? 'auto',
    maxPlayers: match.maxPlayers ?? null,
    featured: match.featured === true,
    registrationEnabled: match.registrationEnabled !== false,
    status: match.status,
  };
}

function mergeConfig(config: Partial<MatchConfigData> | undefined): MatchConfigData {
  const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as MatchConfigData;
  if (!config) return base;
  return {
    gameMode: { ...base.gameMode, ...(config.gameMode ?? {}) },
    maps: Array.isArray(config.maps) ? config.maps : [],
    team: { ...base.team, ...(config.team ?? {}) },
    gameplay: { ...base.gameplay, ...(config.gameplay ?? {}) },
    rules: { ...base.rules, ...(config.rules ?? {}) },
    characterSkills: config.characterSkills ?? null,
    voice: config.voice ?? null,
    environment: config.environment ?? null,
    event: { ...base.event, ...(config.event ?? {}) },
  };
}

export function buildPayload(form: MatchFormState): Record<string, unknown> {
  const schedule = {
    matchDate: form.matchDate ? `${form.matchDate}T00:00:00.000Z` : null,
    startTime: form.startTime,
    endTime: form.endTime,
    timezone: form.timezone,
  };
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    coverImageUrl: form.coverImageUrl.trim(),
    galleryUrls: form.galleryUrls.map((u) => u.trim()).filter(Boolean),
    videoUrl: form.videoUrl.trim(),
    categoryId: form.categoryId,
    categoryName: form.categoryId === 'custom' ? form.categoryName.trim() : '',
    organizer: {
      kind: form.organizerKind,
      name: form.organizerKind === 'custom' ? form.organizerName.trim() : '',
      description: form.organizerKind === 'custom' ? form.organizerDescription.trim() : '',
      profileImageUrl: form.organizerKind === 'custom' ? form.organizerImage.trim() : '',
      website: form.organizerKind === 'custom' ? form.organizerWebsite.trim() : '',
      socialLinks: form.organizerKind === 'custom' ? form.organizerSocial.map((l, i) => ({ platform: l.platform || 'custom', title: l.title, url: l.url, icon: '', visible: true, order: i })) : [],
      buttons: form.organizerKind === 'custom' ? form.organizerButtons.map((b, i) => ({ title: b.title, url: b.url, icon: '', visible: true, order: i })) : [],
    },
    buttons: form.buttons.map((b, i) => ({ title: b.title, url: b.url, icon: b.icon, visible: b.visible, order: i })),
    socialLinks: form.socialLinks.map((l, i) => ({ platform: l.platform || 'custom', title: l.title, url: l.url, icon: l.icon, visible: l.visible, order: i })),
    schedule,
    config: form.config,
    customValues: form.customValues,
    eligibility: form.eligibility,
    capacity: {
      ...form.capacity,
      registrationOpensAt: form.capacity.registrationOpensAt || null,
      registrationClosesAt: form.capacity.registrationClosesAt || null,
    },
    rulesText: form.rulesText.trim(),
    competitionType: form.competitionType,
    classification: form.classification,
    visibility: form.visibility,
    registrationType: form.registrationType,
    approvalMode: form.approvalMode,
    maxPlayers: form.maxPlayers,
    featured: form.featured,
    registrationEnabled: form.registrationEnabled,
    status: form.status,
  };
}

/* ------------------------------------------------------------------ */
/* Helpers for cache                                                      */
/* ------------------------------------------------------------------ */

export const PLATFORMS = ['youtube', 'facebook', 'instagram', 'tiktok', 'discord', 'whatsapp', 'custom'] as const;

export const FIELD_TYPES: { value: string; label: string }[] = [
  { value: 'short_text', label: 'Short Text' },
  { value: 'long_text', label: 'Long Text' },
  { value: 'number', label: 'Number' },
  { value: 'yes_no', label: 'Yes / No' },
  { value: 'dropdown', label: 'Dropdown' },
  { value: 'multi_select', label: 'Multiple Selection' },
  { value: 'date', label: 'Date' },
  { value: 'time', label: 'Time' },
  { value: 'url', label: 'URL' },
  { value: 'image', label: 'Image' },
  { value: 'video', label: 'Video' },
];

export function useMatchConfigData() {
  const [catalogs, setCatalogs] = useState<MatchOptionCatalog[]>([]);
  const [sections, setSections] = useState<{ id: string; title: string; order: number }[]>([]);
  const [definitions, setDefinitions] = useState<MatchDefinitions | null>(null);
  const [categories, setCategories] = useState<MatchCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, cats] = await Promise.all([fetchMatchConfig(), fetchMatchCategories()]);
      setCatalogs(cfg.catalogs);
      setSections(cfg.sections);
      setDefinitions(cfg.definitions);
      setCategories(cats);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { catalogs, sections, definitions, categories, loading, reload: load };
}

export type { MatchConfigData, MatchDefinitions, MatchFieldDefinition, MatchOptionCatalog, MatchSection } from '@/lib/match-api';

export function catalogOptions(catalogs: MatchOptionCatalog[], key: string): { value: string; label: string }[] {
  const c = catalogs.find((x) => x.key === key);
  if (!c) return [];
  return c.options;
}

export function customFieldValue(def: MatchFieldDefinition, values: Record<string, unknown>): unknown {
  return values[def.id] ?? def.defaultValue ?? '';
}