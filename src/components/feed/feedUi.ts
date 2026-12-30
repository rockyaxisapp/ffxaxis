import type { ImagePickerAsset } from 'expo-image-picker';
import type { Ionicons } from '@expo/vector-icons';

import type { FeedCategoryId, FeedPostTypeId } from '../../types/feed';

/** Fixed 6-category palette — keeps the feed visually scannable. */
export const CATEGORY_META: Record<
  FeedCategoryId,
  { color: string; tint: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  general: { color: '#8A97AD', tint: 'rgba(138, 151, 173, 0.12)', icon: 'chatbubbles-outline' },
  gaming: { color: '#38B6FF', tint: 'rgba(56, 182, 255, 0.14)', icon: 'game-controller-outline' },
  lifestyle: { color: '#FF8A3D', tint: 'rgba(255, 138, 61, 0.14)', icon: 'sunny-outline' },
  tips_tricks: { color: '#2FE08C', tint: 'rgba(47, 224, 140, 0.13)', icon: 'bulb-outline' },
  showcase: { color: '#FF5C8A', tint: 'rgba(255, 92, 138, 0.14)', icon: 'sparkles-outline' },
  question: { color: '#A855F7', tint: 'rgba(168, 85, 247, 0.15)', icon: 'help-circle-outline' },
};

export const TYPE_META: Record<
  FeedPostTypeId,
  { label: string; icon: keyof typeof Ionicons.glyphMap; color: string; tint: string }
> = {
  text: { label: 'Text', icon: 'document-text-outline', color: '#8A97AD', tint: 'rgba(138, 151, 173, 0.12)' },
  image: { label: 'Photo', icon: 'image-outline', color: '#38B6FF', tint: 'rgba(56, 182, 255, 0.14)' },
  video: { label: 'Video', icon: 'videocam-outline', color: '#FF5C8A', tint: 'rgba(255, 92, 138, 0.14)' },
  mixed: { label: 'Mixed', icon: 'albums-outline', color: '#A855F7', tint: 'rgba(168, 85, 247, 0.15)' },
};

/** Derives the post type from a list of attachments — mirrors the backend helper. */
export function derivePostType(attachments: { type: 'image' | 'video' }[]): FeedPostTypeId {
  if (!attachments.length) return 'text';
  const hasImage = attachments.some((item) => item.type === 'image');
  const hasVideo = attachments.some((item) => item.type === 'video');
  if (hasImage && hasVideo) return 'mixed';
  return hasVideo ? 'video' : 'image';
}

export function assetKind(asset: ImagePickerAsset): 'image' | 'video' {
  return asset.type === 'video' || (asset.mimeType ?? '').startsWith('video/') ? 'video' : 'image';
}

export function assetName(asset: ImagePickerAsset): string {
  return asset.fileName || `${assetKind(asset)} attachment`;
}

export function formatSize(bytes: number | null | undefined): string {
  if (!bytes || bytes < 1) return '';
  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatTime(value: string | null): string {
  if (!value) return 'Just now';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Just now';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function formatDateTime(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
