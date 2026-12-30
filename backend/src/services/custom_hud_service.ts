import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import type { CustomHudInput, CustomHudPatch } from '../schemas/custom_hud_schemas.js';

const COLLECTION = 'customHudCodes';

export interface CustomHud {
  id: string;
  youtuberName: string;
  profileImageUrl: string;
  server: string;
  hudCode: string;
  description: string;
  note: string;
  isPublished: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : null;
}

function mapCustomHud(id: string, data: Record<string, unknown>): CustomHud {
  return {
    id,
    youtuberName: String(data.youtuberName ?? ''),
    profileImageUrl: String(data.profileImageUrl ?? ''),
    server: String(data.server ?? ''),
    hudCode: String(data.hudCode ?? ''),
    description: String(data.description ?? ''),
    note: String(data.note ?? ''),
    isPublished: data.isPublished === true,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function listCustomHuds(includeUnpublished = false): Promise<CustomHud[]> {
  const snapshot = await firestore().collection(COLLECTION).get();
  return snapshot.docs
    .map((doc) => mapCustomHud(doc.id, doc.data()))
    .filter((hud) => includeUnpublished || hud.isPublished)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function createCustomHud(input: CustomHudInput): Promise<CustomHud> {
  const ref = firestore().collection(COLLECTION).doc();
  const now = FieldValue.serverTimestamp();
  await ref.create({
    ...input,
    isPublished: input.isPublished ?? true,
    createdAt: now,
    updatedAt: now,
  });
  const saved = await ref.get();
  return mapCustomHud(ref.id, saved.data() ?? {});
}

export async function updateCustomHud(id: string, patch: CustomHudPatch): Promise<CustomHud> {
  const ref = firestore().collection(COLLECTION).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'custom_hud_not_found', 'Custom HUD entry not found');

  await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp() });
  const saved = await ref.get();
  return mapCustomHud(ref.id, saved.data() ?? {});
}

export async function deleteCustomHud(id: string): Promise<void> {
  const ref = firestore().collection(COLLECTION).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'custom_hud_not_found', 'Custom HUD entry not found');
  await ref.delete();
}
