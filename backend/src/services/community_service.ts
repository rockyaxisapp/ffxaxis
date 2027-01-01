import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firebaseAuth, firestore } from '../lib/firebase.js';
import {
  DEFAULT_CATEGORIES,
  JoinUsLinksSchema,
  REACTION_TYPES,
  type AnnouncementInput,
  type AnnouncementPatch,
  type CommunityCategoryInput,
  type CreatorAdminInput,
  type JoinUsLinks,
  type NotificationSendInput,
  type ReactionType,
} from '../schemas/community_schemas.js';

/**
 * Community (Notice & Announcements) service.
 *
 * Firestore collections (Admin-SDK only, client rules deny all):
 *   communityMessages       announcement documents
 *   communityCategories     announcement categories
 *   comments                announcement comments (with replies)
 *   commentLikes            one doc per user per comment ("like")
 *   reactions               one doc per user per announcement (`{announcementId}_{uid}`)
 *   commentReports          user-submitted comment reports
 *   creators                creator profiles (approved / pending / etc.)
 *   communityNotifications  admin-sent notifications + templates
 *   notificationPreferences per-user delivery preferences
 *   communityModeration     global moderation settings + per-user restrictions
 *   communitySettings       global community settings (comments/reactions toggles)
 *   adminActivityLogs       audit log of moderation/admin actions
 */

export const COMMUNITY_COLLECTIONS = {
  messages: 'communityMessages',
  categories: 'communityCategories',
  comments: 'comments',
  commentLikes: 'commentLikes',
  reactions: 'reactions',
  commentReports: 'commentReports',
  creators: 'creators',
  notifications: 'communityNotifications',
  notificationTemplates: 'communityNotificationTemplates',
  notificationPreferences: 'notificationPreferences',
  moderation: 'communityModeration',
  settings: 'communitySettings',
  activityLogs: 'adminActivityLogs',
} as const;

const SETTINGS_DOC = 'global';

export interface CommunitySettings {
  commentsGloballyEnabled: boolean;
  reactionsGloballyEnabled: boolean;
  notificationsEnabled: boolean;
  allowedReactionTypes: ReactionType[];
  commentRateLimitPerMinute: number;
  updatedAt: string | null;
}

export interface AnnouncementMedia {
  type: 'image' | 'video';
  url: string;
  caption: string;
}

export interface ActionButton {
  label: string;
  url: string;
  style: 'primary' | 'secondary' | 'download' | 'product';
  /** Optional safe internal destination (preferred over `url` in the app). */
  destination?: string;
  /** Optional item id for a detail destination. */
  targetId?: string;
  /** Whether the button is shown to users. */
  visible: boolean;
  /** Display order (ascending). */
  order: number;
}

export interface Announcement {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  categoryName: string;
  coverImage: string;
  media: AnnouncementMedia[];
  externalLinks: { label: string; url: string }[];
  actionButtons: ActionButton[];
  downloadButtons: ActionButton[];
  productLinks: ActionButton[];
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorRole: 'admin' | 'creator';
  authorAvatar: string;
  authorVerified: boolean;
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  scheduledAt: string | null;
  isPinned: boolean;
  isFeatured: boolean;
  /** Reliable relationship: id of a feed post that already represents this notice. */
  linkedFeaturePostId: string;
  commentsEnabled: boolean;
  reactionsEnabled: boolean;
  views: number;
  commentCount: number;
  reactionCounts: Record<string, number>;
  myReaction?: ReactionType | null;
  createdAt: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
}

export interface CommunityCategory {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  order: number;
  isActive: boolean;
}

export interface CommentAuthor {
  uid: string;
  username: string;
  realName: string;
  avatar: string;
}

export interface Comment {
  id: string;
  announcementId: string;
  parentId: string | null;
  body: string;
  author: CommentAuthor;
  likeCount: number;
  likedByMe: boolean;
  replyCount: number;
  hidden: boolean;
  isMine: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CreatorProfile {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  username: string;
  bio: string;
  avatarUrl: string;
  isVerified: boolean;
  canPublish: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'revoked';
  featured: boolean;
  socials: { tiktok: string; youtube: string; instagram: string; other: string };
  media: AnnouncementMedia[];
  actionButtons: ActionButton[];
  createdAt: string | null;
  updatedAt: string | null;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asMedia(value: unknown): AnnouncementMedia[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item): AnnouncementMedia => ({
      type: item.type === 'video' ? 'video' : 'image',
      url: asString(item.url),
      caption: asString(item.caption),
    }))
    .filter((item) => item.url.length > 0);
}

function asButtons(value: unknown): ActionButton[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      label: asString(item.label),
      url: asString(item.url),
      style: (['primary', 'secondary', 'download', 'product'].includes(String(item.style))
        ? item.style
        : 'primary') as ActionButton['style'],
      destination: typeof item.destination === 'string' && item.destination.length > 0 ? item.destination : undefined,
      targetId: typeof item.targetId === 'string' && item.targetId.length > 0 ? item.targetId : undefined,
      visible: item.visible !== false,
      order: typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : 0,
    }))
    .filter((item) => item.label.length > 0 && item.url.length > 0)
    .sort((a, b) => a.order - b.order);
}

/** Public view: hide `visible: false` buttons and keep display order. */
function publicButtons(value: unknown): ActionButton[] {
  return asButtons(value)
    .filter((b) => b.visible !== false)
    .map((b) => ({ ...b }));
}

/** Removes buttons marked hidden from an announcement for public responses. */
function stripHiddenButtons(a: Announcement): Announcement {
  return {
    ...a,
    actionButtons: a.actionButtons.filter((b) => b.visible !== false),
    downloadButtons: a.downloadButtons.filter((b) => b.visible !== false),
    productLinks: a.productLinks.filter((b) => b.visible !== false),
  };
}

function asLinks(value: unknown): { label: string; url: string }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({ label: asString(item.label), url: asString(item.url) }))
    .filter((item) => item.label.length > 0 && item.url.length > 0);
}

function normalizeReactionCounts(value: unknown): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const type of REACTION_TYPES) counts[type] = 0;
  if (value && typeof value === 'object') {
    for (const [key, count] of Object.entries(value as Record<string, unknown>)) {
      if (typeof count === 'number' && Number.isFinite(count)) counts[key] = count;
    }
  }
  return counts;
}

const DEFAULT_SETTINGS: CommunitySettings = {
  commentsGloballyEnabled: true,
  reactionsGloballyEnabled: true,
  notificationsEnabled: true,
  allowedReactionTypes: [...REACTION_TYPES],
  commentRateLimitPerMinute: 6,
  updatedAt: null,
};

/* ------------------------------------------------------------------ */
/* Global settings (cached)                                            */
/* ------------------------------------------------------------------ */

let settingsCache: { value: CommunitySettings; expiresAt: number } | null = null;
const SETTINGS_TTL_MS = 30_000;

export function clearCommunityCache(): void {
  settingsCache = null;
}

export async function getCommunitySettings(): Promise<CommunitySettings> {
  if (settingsCache && settingsCache.expiresAt > Date.now()) return settingsCache.value;

  const snapshot = await firestore()
    .collection(COMMUNITY_COLLECTIONS.settings)
    .doc(SETTINGS_DOC)
    .get();
  const data = snapshot.data() ?? {};
  const allowed = Array.isArray(data.allowedReactionTypes)
    ? (data.allowedReactionTypes as unknown[])
      .filter((t): t is ReactionType => REACTION_TYPES.includes(t as ReactionType))
    : [...DEFAULT_SETTINGS.allowedReactionTypes];

  const value: CommunitySettings = {
    commentsGloballyEnabled: data.commentsGloballyEnabled !== false,
    reactionsGloballyEnabled: data.reactionsGloballyEnabled !== false,
    notificationsEnabled: data.notificationsEnabled !== false,
    allowedReactionTypes: allowed.length > 0 ? allowed : [...DEFAULT_SETTINGS.allowedReactionTypes],
    commentRateLimitPerMinute: asNumber(data.commentRateLimitPerMinute, 6),
    updatedAt: toIso(data.updatedAt),
  };
  settingsCache = { value, expiresAt: Date.now() + SETTINGS_TTL_MS };
  return value;
}

export async function updateCommunitySettings(
  patch: Partial<Pick<CommunitySettings, 'commentsGloballyEnabled' | 'reactionsGloballyEnabled' | 'notificationsEnabled' | 'allowedReactionTypes' | 'commentRateLimitPerMinute'>>,
): Promise<CommunitySettings> {
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.commentsGloballyEnabled !== undefined) update.commentsGloballyEnabled = patch.commentsGloballyEnabled;
  if (patch.reactionsGloballyEnabled !== undefined) update.reactionsGloballyEnabled = patch.reactionsGloballyEnabled;
  if (patch.notificationsEnabled !== undefined) update.notificationsEnabled = patch.notificationsEnabled;
  if (patch.allowedReactionTypes !== undefined) update.allowedReactionTypes = patch.allowedReactionTypes;
  if (patch.commentRateLimitPerMinute !== undefined) update.commentRateLimitPerMinute = patch.commentRateLimitPerMinute;

  await firestore().collection(COMMUNITY_COLLECTIONS.settings).doc(SETTINGS_DOC).set(update, { merge: true });
  clearCommunityCache();
  return getCommunitySettings();
}

const DEFAULT_JOIN_US_LINKS: JoinUsLinks = [
  { id: 'instagram', label: 'Instagram', handle: '@ffxaxis', url: 'https://www.instagram.com/ffxaxis' },
  { id: 'telegram', label: 'Telegram', handle: 'ffxaxis', url: 'https://t.me/ffxaxis' },
  { id: 'tiktok', label: 'TikTok', handle: '@ffxaxis', url: 'https://www.tiktok.com/@ffxaxis' },
  {
    id: 'whatsapp',
    label: 'WhatsApp Channel',
    handle: 'Follow our channel',
    url: 'https://whatsapp.com/channel/0029Vb6p9OD6buMGD949uX1f',
  },
  { id: 'facebook', label: 'Facebook', handle: 'ffxaxis', url: 'https://www.facebook.com/ffxaxis' },
  { id: 'youtube', label: 'YouTube', handle: '@ffxaxis', url: 'https://www.youtube.com/@ffxaxis' },
];

export async function getJoinUsLinks(): Promise<JoinUsLinks> {
  const snapshot = await firestore()
    .collection(COMMUNITY_COLLECTIONS.settings)
    .doc(SETTINGS_DOC)
    .get();
  const saved = snapshot.data()?.joinUsLinks;
  const parsed = JoinUsLinksSchema.safeParse(saved);
  if (parsed.success) return parsed.data;

  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    const legacy = saved as Record<string, unknown>;
    const migrated = DEFAULT_JOIN_US_LINKS.flatMap((link) => {
      const savedUrl = legacy[link.id];
      if (typeof savedUrl !== 'string') return [link];
      if (!savedUrl.trim()) return [];
      return [{ ...link, url: savedUrl }];
    });
    const legacyLinks = JoinUsLinksSchema.safeParse(migrated);
    if (legacyLinks.success) return legacyLinks.data;
  }

  if (saved === undefined) return DEFAULT_JOIN_US_LINKS;
  throw new Error('Stored Join Us social links are invalid');
}

export async function updateJoinUsLinks(links: JoinUsLinks): Promise<JoinUsLinks> {
  await firestore()
    .collection(COMMUNITY_COLLECTIONS.settings)
    .doc(SETTINGS_DOC)
    .set({ joinUsLinks: links, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return links;
}

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

let categoryCache: { value: CommunityCategory[]; expiresAt: number } | null = null;
const CATEGORY_TTL_MS = 60_000;

export function clearCategoryCache(): void {
  categoryCache = null;
}

function mapCategory(id: string, data: Record<string, unknown>): CommunityCategory {
  return {
    id,
    name: asString(data.name, id),
    description: asString(data.description),
    color: asString(data.color, '#1E90FF'),
    icon: asString(data.icon, 'megaphone-outline'),
    order: asNumber(data.order, 0),
    isActive: data.isActive !== false,
  };
}

export async function listCategories(includeInactive = false): Promise<CommunityCategory[]> {
  if (!includeInactive && categoryCache && categoryCache.expiresAt > Date.now()) {
    return categoryCache.value;
  }
  const snapshot = await firestore().collection(COMMUNITY_COLLECTIONS.categories).get();
  const items = snapshot.docs
    .map((doc) => mapCategory(doc.id, doc.data()))
    .filter((c) => (includeInactive ? true : c.isActive))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  if (!includeInactive) categoryCache = { value: items, expiresAt: Date.now() + CATEGORY_TTL_MS };
  return items;
}

export async function createCategory(input: CommunityCategoryInput): Promise<CommunityCategory> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.categories).doc(input.id);
  const existing = await ref.get();
  if (existing.exists) {
    throw new ApiError(409, 'category_exists', 'That category already exists');
  }
  await ref.create({
    name: input.name,
    description: input.description,
    color: input.color,
    icon: input.icon,
    order: input.order,
    isActive: input.isActive,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  clearCategoryCache();
  const saved = await ref.get();
  return mapCategory(ref.id, saved.data() ?? {});
}

export async function updateCategory(
  id: string,
  patch: Partial<Omit<CommunityCategoryInput, 'id'>>,
): Promise<CommunityCategory> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.categories).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'category_not_found', 'Category not found');
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) update[key] = value;
  }
  await ref.update(update);
  clearCategoryCache();
  const saved = await ref.get();
  return mapCategory(ref.id, saved.data() ?? {});
}

export async function deleteCategory(id: string): Promise<void> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.categories).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'category_not_found', 'Category not found');
  const used = await firestore()
    .collection(COMMUNITY_COLLECTIONS.messages)
    .where('categoryId', '==', id)
    .limit(1)
    .get();
  if (!used.empty) {
    throw new ApiError(409, 'category_in_use', 'Move or delete announcements in this category first');
  }
  await ref.delete();
  clearCategoryCache();
}

/* ------------------------------------------------------------------ */
/* Creators                                                            */
/* ------------------------------------------------------------------ */

function mapCreator(id: string, data: Record<string, unknown>): CreatorProfile {
  const socials = (data.socials ?? {}) as Record<string, unknown>;
  return {
    id,
    uid: asString(data.uid),
    email: asString(data.email),
    displayName: asString(data.displayName),
    username: asString(data.username),
    bio: asString(data.bio),
    avatarUrl: asString(data.avatarUrl),
    isVerified: data.isVerified === true,
    canPublish: data.canPublish === true,
    status: (['pending', 'approved', 'rejected', 'revoked'].includes(String(data.status))
      ? data.status
      : 'pending') as CreatorProfile['status'],
    featured: data.featured === true,
    socials: {
      tiktok: asString(socials.tiktok),
      youtube: asString(socials.youtube),
      instagram: asString(socials.instagram),
      other: asString(socials.other),
    },
    media: asMedia(data.media),
    actionButtons: asButtons(data.actionButtons),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function listCreators(includeAll = false): Promise<CreatorProfile[]> {
  const snapshot = await firestore().collection(COMMUNITY_COLLECTIONS.creators).get();
  return snapshot.docs
    .map((doc) => mapCreator(doc.id, doc.data()))
    .filter((c) => (includeAll ? true : c.status === 'approved' && c.canPublish))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function getCreator(id: string): Promise<CreatorProfile | null> {
  const doc = await firestore().collection(COMMUNITY_COLLECTIONS.creators).doc(id).get();
  if (!doc.exists) return null;
  return mapCreator(doc.id, doc.data() ?? {});
}

/** Finds the approved creator profile linked to a user uid (if any). */
export async function getCreatorByUid(uid: string): Promise<CreatorProfile | null> {
  const snapshot = await firestore()
    .collection(COMMUNITY_COLLECTIONS.creators)
    .where('uid', '==', uid)
    .limit(1)
    .get();
  if (snapshot.empty) return null;
  const doc = snapshot.docs[0]!;
  return mapCreator(doc.id, doc.data() ?? {});
}

export async function createCreator(
  input: CreatorAdminInput & { displayName: string; username: string },
): Promise<CreatorProfile> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.creators).doc();
  const now = FieldValue.serverTimestamp();
  await ref.create({
    uid: input.uid ?? '',
    email: input.email ?? '',
    displayName: input.displayName,
    username: input.username,
    bio: input.bio ?? '',
    avatarUrl: input.avatarUrl ?? '',
    isVerified: input.isVerified === true,
    canPublish: input.canPublish === true,
    status: input.status ?? 'pending',
    featured: input.featured === true,
    socials: input.socials ?? { tiktok: '', youtube: '', instagram: '', other: '' },
    media: input.media ?? [],
    actionButtons: input.actionButtons ?? [],
    createdAt: now,
    updatedAt: now,
  });
  return (await getCreator(ref.id))!;
}

export type CreatorPatch = Partial<
  Omit<CreatorAdminInput, 'displayName' | 'username'> & { displayName: string; username: string }
>;

export async function updateCreator(id: string, patch: CreatorPatch): Promise<CreatorProfile> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.creators).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'creator_not_found', 'Creator not found');
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) update[key] = value;
  }
  await ref.update(update);
  return (await getCreator(id))!;
}

export async function deleteCreator(id: string): Promise<void> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.creators).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'creator_not_found', 'Creator not found');
  await ref.delete();
}

/** A user may apply for a creator profile (one pending application at a time). */
export async function applyForCreator(
  uid: string,
  email: string,
  input: Omit<CreatorAdminInput, 'uid' | 'email'> & { displayName: string; username: string },
): Promise<CreatorProfile> {
  const existing = await getCreatorByUid(uid);
  if (existing) {
    throw new ApiError(409, 'creator_profile_exists', 'You already have a creator profile');
  }
  return createCreator({
    ...input,
    uid,
    email,
    status: 'pending',
    canPublish: false,
    isVerified: false,
  });
}

/* ------------------------------------------------------------------ */
/* Permissions                                                         */
/* ------------------------------------------------------------------ */

export interface ActingUser {
  uid: string;
  role: 'user' | 'admin' | 'moderator';
  email?: string;
  displayName?: string;
  photoUrl?: string;
}

/**
 * Resolves whether a user may publish announcements. Only admins and approved
 * creators with the publishing permission can publish. Never trust the client.
 */
export async function resolveAuthor(user: ActingUser): Promise<{
  canPublish: boolean;
  isAdmin: boolean;
  role: 'admin' | 'creator';
  name: string;
  username: string;
  avatar: string;
  verified: boolean;
}> {
  const isAdmin = user.role === 'admin';
  const adminName = user.displayName?.trim() || 'FFx Axis Team';
  if (isAdmin) {
    return {
      canPublish: true,
      isAdmin: true,
      role: 'admin',
      name: adminName,
      username: 'ffxaxis',
      avatar: user.photoUrl ?? '',
      verified: true,
    };
  }

  const creator = await getCreatorByUid(user.uid);
  if (creator && creator.status === 'approved' && creator.canPublish) {
    return {
      canPublish: true,
      isAdmin: false,
      role: 'creator',
      name: creator.displayName || creator.username || adminName,
      username: creator.username,
      avatar: creator.avatarUrl,
      verified: creator.isVerified,
    };
  }

  return {
    canPublish: false,
    isAdmin: false,
    role: 'creator',
    name: user.displayName?.trim() || '',
    username: '',
    avatar: user.photoUrl ?? '',
    verified: false,
  };
}

/** Loads user profile display info (for comments / authorship). */
export async function getUserDisplay(uid: string): Promise<{ username: string; realName: string; avatar: string }> {
  try {
    const doc = await firestore().collection('users').doc(uid).get();
    const data = doc.data() ?? {};
    return {
      username: asString(data.username) || asString(data.displayName) || 'player',
      realName: asString(data.realName) || asString(data.displayName) || 'Player',
      avatar: asString(data.profileImageUrl) || asString(data.photoUrl),
    };
  } catch {
    return { username: 'player', realName: 'Player', avatar: '' };
  }
}

/* ------------------------------------------------------------------ */
/* Announcements                                                       */
/* ------------------------------------------------------------------ */

function mapAnnouncement(
  id: string,
  data: Record<string, unknown>,
  categoryName = '',
): Announcement {
  return {
    id,
    title: asString(data.title),
    description: asString(data.description),
    categoryId: asString(data.categoryId),
    categoryName: categoryName || asString(data.categoryName),
    coverImage: asString(data.coverImage),
    media: asMedia(data.media),
    externalLinks: asLinks(data.externalLinks),
    actionButtons: asButtons(data.actionButtons),
    downloadButtons: asButtons(data.downloadButtons),
    productLinks: asButtons(data.productLinks),
    authorId: asString(data.authorId),
    authorName: asString(data.authorName, 'FFx Axis'),
    authorUsername: asString(data.authorUsername),
    authorRole: data.authorRole === 'creator' ? 'creator' : 'admin',
    authorAvatar: asString(data.authorAvatar),
    authorVerified: data.authorVerified === true,
    status: (['draft', 'scheduled', 'published', 'archived'].includes(String(data.status))
      ? data.status
      : 'draft') as Announcement['status'],
    scheduledAt: toIso(data.scheduledAt),
    isPinned: data.isPinned === true,
    isFeatured: data.isFeatured === true,
    linkedFeaturePostId: asString(data.linkedFeaturePostId),
    commentsEnabled: data.commentsEnabled !== false,
    reactionsEnabled: data.reactionsEnabled !== false,
    views: asNumber(data.views, 0),
    commentCount: asNumber(data.commentCount, 0),
    reactionCounts: normalizeReactionCounts(data.reactionCounts),
    createdAt: toIso(data.createdAt),
    publishedAt: toIso(data.publishedAt),
    updatedAt: toIso(data.updatedAt),
  };
}

let categoryNameCache = new Map<string, string>();

async function categoryNames(): Promise<Map<string, string>> {
  if (categoryNameCache.size > 0) return categoryNameCache;
  const categories = await listCategories(true);
  categoryNameCache = new Map(categories.map((c) => [c.id, c.name]));
  return categoryNameCache;
}

export function clearCategoryNameCache(): void {
  categoryNameCache = new Map();
}

export interface AnnouncementListParams {
  category?: string;
  search?: string;
  limit?: number;
  cursor?: string;
  featured?: boolean;
  /** When true, includes drafts/scheduled (admin only). */
  includeAllStatuses?: boolean;
}

/**
 * Lists announcements. Published announcements are public (session required
 * by the route); drafts/scheduled only for admins.
 */
async function loadAnnouncements(params: AnnouncementListParams = {}): Promise<{
  announcements: Announcement[];
  nextCursor: string | null;
}> {
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const names = await categoryNames();
  const db = firestore();

  let query: FirebaseFirestore.Query = db.collection(COMMUNITY_COLLECTIONS.messages);
  if (!params.includeAllStatuses) {
    query = query.where('status', '==', 'published');
  }
  if (params.category) query = query.where('categoryId', '==', params.category);
  if (params.featured !== undefined) query = query.where('isFeatured', '==', params.featured);

  // Fetch a page; sorting (pinned → publishedAt desc) is done in memory so the
  // query does not need a composite index for every combination.
  const snapshot = await query.limit(200).get();
  let items = snapshot.docs.map((doc) => mapAnnouncement(doc.id, doc.data(), names.get(asString(doc.data().categoryId)) ?? ''));

  const needle = params.search?.trim().toLowerCase();
  if (needle) {
    items = items.filter(
      (item) =>
        item.title.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle) ||
        item.authorName.toLowerCase().includes(needle),
    );
  }

  items.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return (b.publishedAt ?? b.createdAt ?? '').localeCompare(a.publishedAt ?? a.createdAt ?? '');
  });

  let startIndex = 0;
  if (params.cursor) {
    const found = items.findIndex((item) => item.id === params.cursor);
    startIndex = found >= 0 ? found + 1 : 0;
  }
  const page = items.slice(startIndex, startIndex + limit);
  const nextCursor = startIndex + limit < items.length ? page[page.length - 1]?.id ?? null : null;

  return { announcements: page, nextCursor };
}

/**
 * Public listing wrapper with cache-aside. Admin views (includeAllStatuses)
 * and searches bypass the shared public cache so drafts/scheduled are never
 * served from it.
 */
export async function listAnnouncements(params: AnnouncementListParams = {}): Promise<{
  announcements: Announcement[];
  nextCursor: string | null;
}> {
  if (params.includeAllStatuses || params.search) return loadAnnouncements(params);
  const { TTL, cached } = await import('../lib/cache.js');
  const key = `announcement:list:public:${params.category ?? 'all'}:${params.featured ?? 'any'}:${params.cursor ?? 'first'}:${params.limit ?? 20}`;
  return cached(key, { ttl: TTL.ANNOUNCEMENT_LIST }, async () => {
    const result = await loadAnnouncements(params);
    return { ...result, announcements: result.announcements.map(stripHiddenButtons) };
  });
}

export async function getAnnouncement(id: string): Promise<Announcement | null> {
  const { TTL, cached } = await import('../lib/cache.js');
  return cached(`announcement:detail:${id}`, { ttl: TTL.ANNOUNCEMENT_DETAIL }, async () => {
    const doc = await firestore().collection(COMMUNITY_COLLECTIONS.messages).doc(id).get();
    if (!doc.exists) return null;
    const names = await categoryNames();
    const mapped = mapAnnouncement(doc.id, doc.data() ?? {}, names.get(asString(doc.data()?.categoryId)) ?? '');
    // Public detail: only published notices should hide invisible buttons.
    return mapped.status === 'published' ? stripHiddenButtons(mapped) : mapped;
  });
}

function announcementDocument(input: AnnouncementInput, author: Awaited<ReturnType<typeof resolveAuthor>>) {
  return {
    title: input.title,
    description: input.description,
    categoryId: input.categoryId,
    coverImage: input.coverImage ?? '',
    media: input.media ?? [],
    externalLinks: input.externalLinks ?? [],
    actionButtons: input.actionButtons ?? [],
    downloadButtons: input.downloadButtons ?? [],
    productLinks: input.productLinks ?? [],
    authorId: author.isAdmin ? 'admin' : undefined,
    authorName: author.name,
    authorUsername: author.username,
    authorRole: author.role,
    authorAvatar: author.avatar,
    authorVerified: author.verified,
    status: input.status,
    scheduledAt: input.scheduledAt ? Timestamp.fromDate(new Date(input.scheduledAt)) : null,
    isPinned: input.isPinned,
    isFeatured: input.isFeatured,
    linkedFeaturePostId: input.linkedFeaturePostId ?? '',
    commentsEnabled: input.commentsEnabled,
    reactionsEnabled: input.reactionsEnabled,
  };
}

export async function createAnnouncement(
  user: ActingUser,
  input: AnnouncementInput,
): Promise<Announcement> {
  const author = await resolveAuthor(user);
  if (!author.canPublish) {
    throw new ApiError(403, 'not_allowed', 'Only admins and approved creators can publish announcements');
  }
  const category = await firestore().collection(COMMUNITY_COLLECTIONS.categories).doc(input.categoryId).get();
  if (!category.exists) {
    throw new ApiError(400, 'invalid_category', 'Choose a valid announcement category');
  }

  const ref = firestore().collection(COMMUNITY_COLLECTIONS.messages).doc();
  const now = FieldValue.serverTimestamp();
  const doc = announcementDocument(input, author);
  await ref.create({
    ...doc,
    authorId: author.isAdmin ? user.uid : author.role === 'creator' ? user.uid : '',
    categoryName: asString(category.data()?.name, input.categoryId),
    views: 0,
    commentCount: 0,
    reactionCounts: Object.fromEntries(REACTION_TYPES.map((t) => [t, 0])),
    createdAt: now,
    publishedAt: input.status === 'published' ? now : null,
    updatedAt: now,
  });
  clearCategoryNameCache();
  return (await getAnnouncement(ref.id))!;
}

export async function updateAnnouncement(
  user: ActingUser,
  id: string,
  patch: AnnouncementPatch,
): Promise<Announcement> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.messages).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'announcement_not_found', 'Announcement not found');

  const current = existing.data() ?? {};
  const author = await resolveAuthor(user);
  const ownsIt = author.canPublish && (current.authorId === user.uid || author.isAdmin);
  if (!author.isAdmin && !ownsIt) {
    throw new ApiError(403, 'not_allowed', 'You cannot edit this announcement');
  }

  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (key === 'scheduledAt') {
      update.scheduledAt = value ? Timestamp.fromDate(new Date(String(value))) : null;
      continue;
    }
    update[key] = value;
  }
  if (patch.status === 'published' && !current.publishedAt) {
    update.publishedAt = FieldValue.serverTimestamp();
  }
  if (patch.categoryId) {
    const cat = await firestore().collection(COMMUNITY_COLLECTIONS.categories).doc(patch.categoryId).get();
    if (!cat.exists) throw new ApiError(400, 'invalid_category', 'Choose a valid announcement category');
    update.categoryName = asString(cat.data()?.name, patch.categoryId);
    clearCategoryNameCache();
  }

  await ref.update(update);
  return (await getAnnouncement(id))!;
}

export async function deleteAnnouncement(user: ActingUser, id: string): Promise<void> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.messages).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'announcement_not_found', 'Announcement not found');
  const author = await resolveAuthor(user);
  if (!author.isAdmin && existing.data()?.authorId !== user.uid) {
    throw new ApiError(403, 'not_allowed', 'You cannot delete this announcement');
  }
  await ref.delete();
}

/** Increments the view counter (best-effort, never user-supplied). */
export async function recordAnnouncementView(id: string): Promise<void> {
  try {
    await firestore()
      .collection(COMMUNITY_COLLECTIONS.messages)
      .doc(id)
      .update({ views: FieldValue.increment(1) });
  } catch {
    // Non-critical.
  }
}

/** Publishes any scheduled announcements whose time has come. */
export async function publishDueScheduled(): Promise<number> {
  const now = Date.now();
  const snapshot = await firestore()
    .collection(COMMUNITY_COLLECTIONS.messages)
    .where('status', '==', 'scheduled')
    .limit(50)
    .get();
  let published = 0;
  for (const doc of snapshot.docs) {
    const scheduledAt = doc.data().scheduledAt;
    const when = scheduledAt instanceof Timestamp ? scheduledAt.toMillis() : 0;
    if (when > 0 && when <= now) {
      await doc.ref.update({
        status: 'published',
        publishedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      published += 1;
    }
  }
  return published;
}

/* ------------------------------------------------------------------ */
/* Comments                                                            */
/* ------------------------------------------------------------------ */

function mapComment(
  id: string,
  data: Record<string, unknown>,
  likedByMe: boolean,
  isMine: boolean,
): Comment {
  const author = (data.author ?? {}) as Record<string, unknown>;
  return {
    id,
    announcementId: asString(data.announcementId),
    parentId: typeof data.parentId === 'string' && data.parentId ? data.parentId : null,
    body: asString(data.body),
    author: {
      uid: asString(author.uid),
      username: asString(author.username, 'player'),
      realName: asString(author.realName, 'Player'),
      avatar: asString(author.avatar),
    },
    likeCount: asNumber(data.likeCount, 0),
    likedByMe,
    replyCount: asNumber(data.replyCount, 0),
    hidden: data.hidden === true,
    isMine,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

/** Per-user comment restriction state (temporary or permanent). */
export async function getCommentRestriction(uid: string): Promise<{
  blocked: boolean;
  bannedUntil: string | null;
  reason: string;
}> {
  const doc = await firestore()
    .collection(COMMUNITY_COLLECTIONS.moderation)
    .doc(`user:${uid}`)
    .get();
  const data = doc.data() ?? {};
  const bannedUntil = toIso(data.bannedUntil);
  const mode = asString(data.mode);
  const isBanned =
    mode === 'block' ||
    mode === 'restrict_permanent' ||
    (mode === 'restrict_temp' && (!bannedUntil || new Date(bannedUntil).getTime() > Date.now()));
  return { blocked: isBanned, bannedUntil, reason: asString(data.reason) };
}

export async function setCommentRestriction(
  uid: string,
  input: { mode: 'block' | 'restrict_temp' | 'restrict_permanent' | 'clear'; hours?: number; reason?: string },
): Promise<void> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.moderation).doc(`user:${uid}`);
  if (input.mode === 'clear') {
    await ref.delete();
    return;
  }
  const now = FieldValue.serverTimestamp();
  if (input.mode === 'restrict_temp') {
    const hours = input.hours ?? 24;
    await ref.set(
      {
        mode: 'restrict_temp',
        bannedUntil: Timestamp.fromMillis(Date.now() + hours * 60 * 60 * 1000),
        reason: input.reason ?? '',
        updatedAt: now,
      },
      { merge: true },
    );
    return;
  }
  await ref.set(
    {
      mode: input.mode,
      bannedUntil: null,
      reason: input.reason ?? '',
      updatedAt: now,
    },
    { merge: true },
  );
}

/** Returns true if the user is allowed to comment on this announcement. */
export async function assertCanComment(
  user: ActingUser,
  announcement: { id: string; commentsEnabled: boolean },
): Promise<void> {
  const settings = await getCommunitySettings();
  if (!settings.commentsGloballyEnabled) {
    throw new ApiError(403, 'comments_disabled', 'Comments are currently disabled');
  }
  if (!announcement.commentsEnabled) {
    throw new ApiError(403, 'comments_disabled', 'Comments are disabled on this announcement');
  }
  const restriction = await getCommentRestriction(user.uid);
  if (restriction.blocked) {
    throw new ApiError(403, 'commenting_restricted', 'You are not allowed to comment right now');
  }
}

/** Simple sliding-window rate limit for comments (per user, in memory + Firestore counter). */
const commentWindows = new Map<string, number[]>();

export function checkCommentRateLimit(uid: string, perMinute: number): void {
  const now = Date.now();
  const windowStart = now - 60_000;
  const recent = (commentWindows.get(uid) ?? []).filter((t) => t > windowStart);
  if (recent.length >= perMinute) {
    throw new ApiError(429, 'rate_limited', 'You are commenting too fast. Please wait a moment.');
  }
  recent.push(now);
  commentWindows.set(uid, recent);
}

export async function listComments(
  announcementId: string,
  viewerUid: string,
  options: { limit?: number; cursor?: string; includeHidden?: boolean } = {},
): Promise<{ comments: Comment[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(options.limit ?? 15, 1), 50);
  const snapshot = await firestore()
    .collection(COMMUNITY_COLLECTIONS.comments)
    .where('announcementId', '==', announcementId)
    .limit(300)
    .get();

  let docs = snapshot.docs;
  // Top-level comments first; replies are loaded separately when a thread opens.
  if (!options.includeHidden) {
    docs = docs.filter((doc) => doc.data().hidden !== true || doc.data().authorUid === viewerUid);
  }

  const items = docs
    .map((doc) => mapComment(doc.id, doc.data(), false, doc.data().authorUid === viewerUid))
    .filter((c) => c.parentId === null)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

  // Load "liked by me" flags for the page.
  const pageIds = items.map((c) => c.id);
  const likedIds = new Set<string>();
  if (pageIds.length > 0 && viewerUid) {
    const likeDocs = await firestore()
      .collection(COMMUNITY_COLLECTIONS.commentLikes)
      .where('userId', '==', viewerUid)
      .limit(300)
      .get();
    for (const doc of likeDocs.docs) {
      const cid = asString(doc.data().commentId);
      if (cid) likedIds.add(cid);
    }
  }

  let startIndex = 0;
  if (options.cursor) {
    const found = items.findIndex((c) => c.id === options.cursor);
    startIndex = found >= 0 ? found + 1 : 0;
  }
  const page = items.slice(startIndex, startIndex + limit).map((c) => ({ ...c, likedByMe: likedIds.has(c.id) }));
  const nextCursor = startIndex + limit < items.length ? page[page.length - 1]?.id ?? null : null;

  return { comments: page, nextCursor };
}

/** Loads replies for a parent comment. */
export async function listReplies(
  parentId: string,
  viewerUid: string,
): Promise<Comment[]> {
  const snapshot = await firestore()
    .collection(COMMUNITY_COLLECTIONS.comments)
    .where('parentId', '==', parentId)
    .limit(100)
    .get();

  return snapshot.docs
    .filter((doc) => doc.data().hidden !== true || doc.data().authorUid === viewerUid)
    .map((doc) => mapComment(doc.id, doc.data(), false, doc.data().authorUid === viewerUid))
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
}

export async function addComment(
  user: ActingUser,
  announcementId: string,
  body: string,
  parentId: string | null,
): Promise<Comment> {
  const announcement = await getAnnouncement(announcementId);
  if (!announcement || announcement.status !== 'published') {
    throw new ApiError(404, 'announcement_not_found', 'Announcement not found');
  }
  await assertCanComment(user, announcement);

  const settings = await getCommunitySettings();
  checkCommentRateLimit(user.uid, settings.commentRateLimitPerMinute);

  const display = await getUserDisplay(user.uid);

  if (parentId) {
    const parent = await firestore().collection(COMMUNITY_COLLECTIONS.comments).doc(parentId).get();
    if (!parent.exists || parent.data()?.announcementId !== announcementId) {
      throw new ApiError(404, 'comment_not_found', 'The comment you are replying to no longer exists');
    }
    if (parent.data()?.parentId) {
      throw new ApiError(400, 'invalid_parent', 'Replies can only be added to top-level comments');
    }
  }

  const ref = firestore().collection(COMMUNITY_COLLECTIONS.comments).doc();
  const now = FieldValue.serverTimestamp();
  await ref.create({
    announcementId,
    parentId,
    body,
    authorUid: user.uid,
    author: {
      uid: user.uid,
      username: display.username,
      realName: display.realName,
      avatar: display.avatar,
    },
    likeCount: 0,
    replyCount: 0,
    hidden: false,
    createdAt: now,
    updatedAt: now,
  });

  // Update counters in the announcement document efficiently.
  const announcementRef = firestore().collection(COMMUNITY_COLLECTIONS.messages).doc(announcementId);
  if (parentId) {
    await firestore()
      .collection(COMMUNITY_COLLECTIONS.comments)
      .doc(parentId)
      .update({ replyCount: FieldValue.increment(1) });
  }
  await announcementRef.update({ commentCount: FieldValue.increment(1) });

  const saved = await ref.get();
  return mapComment(ref.id, saved.data() ?? {}, false, true);
}

export async function editComment(user: ActingUser, commentId: string, body: string): Promise<Comment> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.comments).doc(commentId);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'comment_not_found', 'Comment not found');
  if (existing.data()?.authorUid !== user.uid) {
    throw new ApiError(403, 'not_allowed', 'You can only edit your own comments');
  }
  await ref.update({ body, editedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  const saved = await ref.get();
  return mapComment(ref.id, saved.data() ?? {}, false, true);
}

export async function deleteComment(user: ActingUser, commentId: string): Promise<void> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.comments).doc(commentId);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'comment_not_found', 'Comment not found');
  const isAdmin = user.role === 'admin';
  if (!isAdmin && existing.data()?.authorUid !== user.uid) {
    throw new ApiError(403, 'not_allowed', 'You can only delete your own comments');
  }
  const data = existing.data() ?? {};
  const announcementId = asString(data.announcementId);
  const parentId = asString(data.parentId) || null;

  // Remove the comment and its direct replies (bounded).
  const replies = await firestore()
    .collection(COMMUNITY_COLLECTIONS.comments)
    .where('parentId', '==', commentId)
    .limit(100)
    .get();
  const batch = firestore().batch();
  batch.delete(ref);
  for (const reply of replies.docs) batch.delete(reply.ref);
  await batch.commit();

  if (announcementId) {
    const decrement = 1 + replies.size;
    try {
      await firestore()
        .collection(COMMUNITY_COLLECTIONS.messages)
        .doc(announcementId)
        .update({ commentCount: FieldValue.increment(-decrement) });
    } catch {
      // Counter updates are best-effort.
    }
    if (parentId) {
      await firestore()
        .collection(COMMUNITY_COLLECTIONS.comments)
        .doc(parentId)
        .update({ replyCount: FieldValue.increment(-1) })
        .catch(() => undefined);
    }
  }
}

export async function toggleCommentLike(user: ActingUser, commentId: string): Promise<{
  liked: boolean;
  likeCount: number;
}> {
  const commentRef = firestore().collection(COMMUNITY_COLLECTIONS.comments).doc(commentId);
  const existing = await commentRef.get();
  if (!existing.exists) throw new ApiError(404, 'comment_not_found', 'Comment not found');

  const likeId = `${commentId}_${user.uid}`;
  const likeRef = firestore().collection(COMMUNITY_COLLECTIONS.commentLikes).doc(likeId);

  const result = await firestore().runTransaction(async (tx) => {
    const [likeSnap, commentSnap] = await Promise.all([tx.get(likeRef), tx.get(commentRef)]);
    const current = asNumber(commentSnap.data()?.likeCount, 0);
    if (likeSnap.exists) {
      tx.delete(likeRef);
      tx.update(commentRef, { likeCount: Math.max(0, current - 1) });
      return { liked: false, likeCount: Math.max(0, current - 1) };
    }
    tx.set(likeRef, {
      commentId,
      userId: user.uid,
      announcementId: asString(commentSnap.data()?.announcementId),
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(commentRef, { likeCount: current + 1 });
    return { liked: true, likeCount: current + 1 };
  });

  return result;
}

export async function reportComment(
  user: ActingUser,
  commentId: string,
  reason: string,
  details: string,
): Promise<void> {
  const comment = await firestore().collection(COMMUNITY_COLLECTIONS.comments).doc(commentId).get();
  if (!comment.exists) throw new ApiError(404, 'comment_not_found', 'Comment not found');

  // One report per user per comment (prevents report spam).
  const reportId = `${commentId}_${user.uid}`;
  const reportRef = firestore().collection(COMMUNITY_COLLECTIONS.commentReports).doc(reportId);
  const existing = await reportRef.get();
  if (existing.exists) {
    throw new ApiError(409, 'already_reported', 'You have already reported this comment');
  }
  await reportRef.create({
    commentId,
    announcementId: asString(comment.data()?.announcementId),
    reporterUid: user.uid,
    reason,
    details,
    status: 'open',
    createdAt: FieldValue.serverTimestamp(),
  });
}

export async function hideComment(
  admin: ActingUser,
  commentId: string,
  hidden: boolean,
  reason: string,
): Promise<Comment> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.comments).doc(commentId);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'comment_not_found', 'Comment not found');
  await ref.update({
    hidden,
    hiddenBy: hidden ? admin.uid : null,
    hiddenReason: hidden ? reason : '',
    moderatedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  const saved = await ref.get();
  return mapComment(ref.id, saved.data() ?? {}, false, false);
}

/* ------------------------------------------------------------------ */
/* Reactions                                                           */
/* ------------------------------------------------------------------ */

export async function setReaction(
  user: ActingUser,
  announcementId: string,
  type: ReactionType | null,
): Promise<{ reactionCounts: Record<string, number>; myReaction: ReactionType | null }> {
  const settings = await getCommunitySettings();
  if (!settings.reactionsGloballyEnabled) {
    throw new ApiError(403, 'reactions_disabled', 'Reactions are currently disabled');
  }

  const announcementRef = firestore().collection(COMMUNITY_COLLECTIONS.messages).doc(announcementId);
  const reactionRef = firestore().collection(COMMUNITY_COLLECTIONS.reactions).doc(`${announcementId}_${user.uid}`);

  return firestore().runTransaction(async (tx) => {
    const [announcementSnap, reactionSnap] = await Promise.all([
      tx.get(announcementRef),
      tx.get(reactionRef),
    ]);
    if (!announcementSnap.exists) {
      throw new ApiError(404, 'announcement_not_found', 'Announcement not found');
    }
    const data = announcementSnap.data() ?? {};
    if (data.status !== 'published') {
      throw new ApiError(404, 'announcement_not_found', 'Announcement not found');
    }
    if (data.reactionsEnabled === false) {
      throw new ApiError(403, 'reactions_disabled', 'Reactions are disabled on this announcement');
    }

    const current = normalizeReactionCounts(data.reactionCounts);
    const previous = reactionSnap.exists ? (asString(reactionSnap.data()?.type) as ReactionType) : null;

    // Remove the previous reaction (if any) before applying the new one:
    // one reaction per user per announcement.
    if (previous && current[previous] !== undefined) {
      current[previous] = Math.max(0, current[previous]! - 1);
    }

    let nextReaction: ReactionType | null = null;
    if (type && type !== previous) {
      if (!settings.allowedReactionTypes.includes(type)) {
        throw new ApiError(400, 'invalid_reaction', 'That reaction is not available');
      }
      nextReaction = type;
      current[type] = (current[type] ?? 0) + 1;
    } else if (type && type === previous) {
      // Tapping the same reaction removes it.
      nextReaction = null;
    }

    if (nextReaction) {
      tx.set(reactionRef, {
        announcementId,
        userId: user.uid,
        type: nextReaction,
        createdAt: FieldValue.serverTimestamp(),
      });
    } else {
      tx.delete(reactionRef);
    }

    tx.update(announcementRef, { reactionCounts: current });
    return { reactionCounts: current, myReaction: nextReaction };
  });
}

export async function getMyReaction(announcementId: string, uid: string): Promise<ReactionType | null> {
  const doc = await firestore()
    .collection(COMMUNITY_COLLECTIONS.reactions)
    .doc(`${announcementId}_${uid}`)
    .get();
  if (!doc.exists) return null;
  const type = asString(doc.data()?.type);
  return REACTION_TYPES.includes(type as ReactionType) ? (type as ReactionType) : null;
}

export async function getMyReactions(
  announcementIds: string[],
  uid: string,
): Promise<Record<string, ReactionType | null>> {
  if (announcementIds.length === 0) return {};

  const db = firestore();
  const refs = announcementIds.map((id) =>
    db.collection(COMMUNITY_COLLECTIONS.reactions).doc(`${id}_${uid}`),
  );
  const snapshots = await db.getAll(...refs);

  return snapshots.reduce<Record<string, ReactionType | null>>((result, snapshot, index) => {
    const announcementId = announcementIds[index];
    if (!announcementId) return result;
    const type = asString(snapshot.data()?.type);
    result[announcementId] =
      snapshot.exists && REACTION_TYPES.includes(type as ReactionType) ? (type as ReactionType) : null;
    return result;
  }, {});
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

export interface CommunityNotification {
  id: string;
  title: string;
  body: string;
  announcementId: string | null;
  target: 'all' | 'creators' | 'admins';
  status: 'sent' | 'scheduled' | 'failed';
  scheduledAt: string | null;
  sentAt: string | null;
  failureCount: number;
  successCount: number;
  tokenCount: number;
  createdBy: string;
  templateKey: string;
  createdAt: string | null;
}

function mapNotification(id: string, data: Record<string, unknown>): CommunityNotification {
  return {
    id,
    title: asString(data.title),
    body: asString(data.body),
    announcementId: typeof data.announcementId === 'string' ? data.announcementId : null,
    target: (['all', 'creators', 'admins'].includes(String(data.target)) ? data.target : 'all') as CommunityNotification['target'],
    status: (['sent', 'scheduled', 'failed'].includes(String(data.status)) ? data.status : 'sent') as CommunityNotification['status'],
    scheduledAt: toIso(data.scheduledAt),
    sentAt: toIso(data.sentAt),
    failureCount: asNumber(data.failureCount, 0),
    successCount: asNumber(data.successCount, 0),
    tokenCount: asNumber(data.tokenCount, 0),
    createdBy: asString(data.createdBy),
    templateKey: asString(data.templateKey),
    createdAt: toIso(data.createdAt),
  };
}

export async function listNotifications(limit = 50): Promise<CommunityNotification[]> {
  const snapshot = await firestore()
    .collection(COMMUNITY_COLLECTIONS.notifications)
    .orderBy('createdAt', 'desc')
    .limit(Math.min(Math.max(limit, 1), 100))
    .get();
  return snapshot.docs.map((doc) => mapNotification(doc.id, doc.data()));
}

/** Stores a notification record and returns it. Delivery happens via FCM. */
export async function createNotificationRecord(
  input: NotificationSendInput & { templateKey?: string },
  createdBy: string,
  delivery?: { successCount: number; failureCount: number; tokenCount: number },
): Promise<CommunityNotification> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.notifications).doc();
  const scheduledAt = input.scheduledAt ? Timestamp.fromDate(new Date(input.scheduledAt)) : null;
  const isScheduled = Boolean(scheduledAt && scheduledAt.toMillis() > Date.now());
  await ref.create({
    title: input.title,
    body: input.body,
    announcementId: input.announcementId ?? null,
    target: input.target ?? input.audience ?? 'all',
    status: isScheduled ? 'scheduled' : 'sent',
    scheduledAt,
    sentAt: isScheduled ? null : FieldValue.serverTimestamp(),
    successCount: delivery?.successCount ?? 0,
    failureCount: delivery?.failureCount ?? 0,
    tokenCount: delivery?.tokenCount ?? 0,
    createdBy,
    templateKey: input.templateKey ?? '',
    createdAt: FieldValue.serverTimestamp(),
  });
  const saved = await ref.get();
  return mapNotification(ref.id, saved.data() ?? {});
}

/** Records that a notification was delivered (after FCM send). */
export async function markNotificationDelivered(id: string): Promise<void> {
  await firestore().collection(COMMUNITY_COLLECTIONS.notifications).doc(id).delete();
}

export async function deleteNotification(id: string): Promise<void> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.notifications).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'notification_not_found', 'Notification not found');
  await ref.delete();
}

/** Avoids duplicate announcements notifications: remembers the last announcement id sent. */
export async function notificationAlreadySentForAnnouncement(announcementId: string): Promise<boolean> {
  const snapshot = await firestore()
    .collection(COMMUNITY_COLLECTIONS.notifications)
    .where('announcementId', '==', announcementId)
    .where('status', '==', 'sent')
    .limit(1)
    .get();
  return !snapshot.empty;
}

export async function listNotificationTemplates() {
  const snapshot = await firestore().collection(COMMUNITY_COLLECTIONS.notificationTemplates).get();
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      key: asString(data.key, doc.id),
      name: asString(data.name),
      title: asString(data.title),
      body: asString(data.body),
      updatedAt: toIso(data.updatedAt),
    };
  });
}

export async function saveNotificationTemplate(input: {
  key: string;
  name: string;
  title: string;
  body: string;
}) {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.notificationTemplates).doc(input.key);
  await ref.set({ ...input, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  const saved = await ref.get();
  const data = saved.data() ?? {};
  return {
    id: ref.id,
    key: asString(data.key, input.key),
    name: asString(data.name),
    title: asString(data.title),
    body: asString(data.body),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function deleteNotificationTemplate(key: string): Promise<void> {
  await firestore().collection(COMMUNITY_COLLECTIONS.notificationTemplates).doc(key).delete();
}

/* User notification preferences */

export interface NotificationPreferences {
  newAnnouncements: boolean;
  importantNotices: boolean;
  commentReplies: boolean;
  commentReactions: boolean;
  adminMessages: boolean;
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  newAnnouncements: true,
  importantNotices: true,
  commentReplies: true,
  commentReactions: true,
  adminMessages: true,
};

export async function getNotificationPreferences(uid: string): Promise<NotificationPreferences> {
  const doc = await firestore()
    .collection(COMMUNITY_COLLECTIONS.notificationPreferences)
    .doc(uid)
    .get();
  const data = doc.data() ?? {};
  return {
    newAnnouncements: data.newAnnouncements !== false,
    importantNotices: data.importantNotices !== false,
    commentReplies: data.commentReplies !== false,
    commentReactions: data.commentReactions !== false,
    adminMessages: data.adminMessages !== false,
  };
}

export async function updateNotificationPreferences(
  uid: string,
  patch: Partial<NotificationPreferences>,
): Promise<NotificationPreferences> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.notificationPreferences).doc(uid);
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) update[key] = value;
  }
  await ref.set(update, { merge: true });
  return getNotificationPreferences(uid);
}

/** Registers a user's FCM device token (deduplicated by token). */
export async function registerDeviceToken(
  uid: string,
  token: string,
  platform: 'android' | 'ios' | 'web' = 'android',
): Promise<void> {
  if (!token || token.length < 20) {
    throw new ApiError(400, 'invalid_token', 'A valid device token is required');
  }
  const ref = firestore().collection('users').doc(uid);
  await ref.set(
    {
      fcmTokens: FieldValue.arrayUnion(token),
      fcmTokenMeta: { [token.slice(0, 40)]: { platform, updatedAt: new Date().toISOString() } },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

export async function unregisterDeviceToken(uid: string, token: string): Promise<void> {
  await firestore()
    .collection('users')
    .doc(uid)
    .update({ fcmTokens: FieldValue.arrayRemove(token) })
    .catch(() => undefined);
}

/* ------------------------------------------------------------------ */
/* Analytics / reports / audit                                         */
/* ------------------------------------------------------------------ */

export interface CommunityAnalytics {
  totalAnnouncements: number;
  publishedAnnouncements: number;
  draftAnnouncements: number;
  scheduledAnnouncements: number;
  totalViews: number;
  totalComments: number;
  totalReactions: number;
  totalCreators: number;
  pendingCreators: number;
  openReports: number;
  mostViewed: { id: string; title: string; views: number }[];
  mostEngaged: { id: string; title: string; engagement: number }[];
  recentActivity: { id: string; action: string; target: string; actorEmail: string; createdAt: string | null }[];
}

export async function getAnalytics(): Promise<CommunityAnalytics> {
  const db = firestore();
  const [messagesSnap, creatorsSnap, reportsSnap, commentsCount, reactionsCount, activity] = await Promise.all([
    db.collection(COMMUNITY_COLLECTIONS.messages).limit(500).get(),
    db.collection(COMMUNITY_COLLECTIONS.creators).limit(500).get(),
    db.collection(COMMUNITY_COLLECTIONS.commentReports).where('status', '==', 'open').limit(200).get(),
    db.collection(COMMUNITY_COLLECTIONS.comments).count().get(),
    db.collection(COMMUNITY_COLLECTIONS.reactions).count().get(),
    listCommunityActivity(15),
  ]);

  let publishedAnnouncements = 0;
  let draftAnnouncements = 0;
  let scheduledAnnouncements = 0;
  let totalViews = 0;
  let totalReactions = 0;
  const all: Announcement[] = [];

  for (const doc of messagesSnap.docs) {
    const data = doc.data();
    const status = asString(data.status);
    if (status === 'published') publishedAnnouncements += 1;
    else if (status === 'draft') draftAnnouncements += 1;
    else if (status === 'scheduled') scheduledAnnouncements += 1;

    const views = asNumber(data.views, 0);
    totalViews += views;
    const counts = normalizeReactionCounts(data.reactionCounts);
    const reactions = Object.values(counts).reduce((sum, n) => sum + n, 0);
    totalReactions += reactions;
    all.push({
      ...mapAnnouncement(doc.id, data),
      views,
      reactionCounts: counts,
    });
  }

  const totalCreators = creatorsSnap.size;
  const pendingCreators = creatorsSnap.docs.filter((d) => asString(d.data().status) === 'pending').length;

  const mostViewed = [...all]
    .sort((a, b) => b.views - a.views)
    .slice(0, 5)
    .map((a) => ({ id: a.id, title: a.title, views: a.views }));

  const mostEngaged = [...all]
    .map((a) => ({
      id: a.id,
      title: a.title,
      engagement:
        a.views + a.commentCount * 3 + Object.values(a.reactionCounts).reduce((s, n) => s + n, 0) * 2,
    }))
    .sort((a, b) => b.engagement - a.engagement)
    .slice(0, 5);

  return {
    totalAnnouncements: messagesSnap.size,
    publishedAnnouncements,
    draftAnnouncements,
    scheduledAnnouncements,
    totalViews,
    totalComments: commentsCount.data().count,
    totalReactions,
    totalCreators,
    pendingCreators,
    openReports: reportsSnap.size,
    mostViewed,
    mostEngaged,
    recentActivity: activity,
  };
}

export async function listCommentReports(status?: string) {
  let query: FirebaseFirestore.Query = firestore().collection(COMMUNITY_COLLECTIONS.commentReports);
  if (status) query = query.where('status', '==', status);
  const snapshot = await query.limit(200).get();
  return snapshot.docs
    .map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        commentId: asString(data.commentId),
        announcementId: asString(data.announcementId),
        reporterUid: asString(data.reporterUid),
        reason: asString(data.reason),
        details: asString(data.details),
        status: asString(data.status, 'open'),
        createdAt: toIso(data.createdAt),
      };
    })
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function resolveCommentReport(
  reportId: string,
  resolution: 'resolved' | 'dismissed',
  admin: ActingUser,
): Promise<void> {
  const ref = firestore().collection(COMMUNITY_COLLECTIONS.commentReports).doc(reportId);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'report_not_found', 'Report not found');
  await ref.update({
    status: resolution,
    resolvedBy: admin.uid,
    resolvedAt: FieldValue.serverTimestamp(),
  });
}

export async function listAdminComments(params: {
  search?: string;
  announcementId?: string;
  includeHidden?: boolean;
  limit?: number;
}): Promise<Comment[]> {
  let query: FirebaseFirestore.Query = firestore().collection(COMMUNITY_COLLECTIONS.comments);
  if (params.announcementId) query = query.where('announcementId', '==', params.announcementId);
  const snapshot = await query.limit(300).get();

  let docs = snapshot.docs;
  if (!params.includeHidden) docs = docs.filter((doc) => doc.data().hidden !== true);

  const needle = params.search?.trim().toLowerCase();
  let items = docs.map((doc) => mapComment(doc.id, doc.data(), false, false));
  if (needle) {
    items = items.filter(
      (c) =>
        c.body.toLowerCase().includes(needle) ||
        c.author.username.toLowerCase().includes(needle) ||
        c.author.realName.toLowerCase().includes(needle),
    );
  }
  return items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).slice(0, Math.min(params.limit ?? 100, 300));
}

export async function logCommunityActivity(
  actor: { uid: string; email?: string },
  action: string,
  target: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  // Any admin/community mutation invalidates the admin-panel caches.
  void import('../lib/cache.js').then((c) => c.invalidateAdmin()).catch(() => undefined);
  try {
    await firestore().collection(COMMUNITY_COLLECTIONS.activityLogs).add({
      action,
      target,
      details,
      actorUid: actor.uid,
      actorEmail: actor.email ?? '',
      createdAt: FieldValue.serverTimestamp(),
      module: 'community',
    });
  } catch (err) {
    console.warn('[community audit] failed to write activity', err);
  }
}

export async function listCommunityActivity(limit = 30) {
  const snapshot = await firestore()
    .collection(COMMUNITY_COLLECTIONS.activityLogs)
    .orderBy('createdAt', 'desc')
    .limit(Math.min(Math.max(limit, 1), 100))
    .get();
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      action: asString(data.action),
      target: asString(data.target),
      details: (data.details ?? {}) as Record<string, unknown>,
      actorUid: asString(data.actorUid),
      actorEmail: asString(data.actorEmail),
      createdAt: toIso(data.createdAt),
    };
  });
}

export { DEFAULT_CATEGORIES, REACTION_TYPES, DEFAULT_PREFERENCES, announcementDocument };
export { firebaseAuth };
