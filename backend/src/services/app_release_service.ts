import { FieldValue, Timestamp, type DocumentData } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';

/**
 * In-app APK release management.
 *
 *  Collection `appReleases` holds one doc per release. The "latest published"
 *  release is the highest `versionCode` with `published: true`.
 *
 *  Update check rules (client sends its installed versionCode):
 *   - No published release / client already >= latest          → no update
 *   - client < latest && client < minSupportedVersionCode       → mandatory
 *   - client < latest                                           → optional
 */

export const APP_RELEASES = 'appReleases';

export interface AppReleaseView {
  id: string;
  versionName: string;
  versionCode: number;
  minSupportedVersionCode: number;
  mandatory: boolean;
  description: string;
  releaseNotes: { section: string; items: string[]; link?: string; linkTargetId?: string }[];
  downloadUrl: string;
  fallbackDownloadUrl: string;
  bannerUrl: string;
  sha256: string;
  published: boolean;
  publishedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  createdBy: string;
  createdByEmail: string;
  /** Size of the uploaded APK in bytes (0 if unknown). */
  apkSize: number;
}

export interface UpdateCheckResult {
  updateAvailable: boolean;
  mandatory: boolean;
  release: AppReleaseView | null;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}
function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function toIso(v: unknown): string | null {
  if (v instanceof Timestamp) return v.toDate().toISOString();
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'string') return v;
  return null;
}

function mapRelease(id: string, data: DocumentData): AppReleaseView {
  return {
    id,
    versionName: str(data.versionName),
    versionCode: num(data.versionCode),
    minSupportedVersionCode: num(data.minSupportedVersionCode),
    mandatory: data.mandatory === true,
    description: str(data.description),
    releaseNotes: Array.isArray(data.releaseNotes) ? data.releaseNotes : [],
    downloadUrl: str(data.downloadUrl),
    fallbackDownloadUrl: str(data.fallbackDownloadUrl),
    bannerUrl: str(data.bannerUrl),
    sha256: str(data.sha256),
    published: data.published === true,
    publishedAt: toIso(data.publishedAt),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    createdBy: str(data.createdBy),
    createdByEmail: str(data.createdByEmail),
    apkSize: num(data.apkSize),
  };
}

/** Latest published release by versionCode (highest). */
export async function getLatestPublishedRelease(): Promise<AppReleaseView | null> {
  const db = firestore();
  const snap = await db
    .collection(APP_RELEASES)
    .where('published', '==', true)
    .orderBy('versionCode', 'desc')
    .limit(1)
    .get()
    .catch(() => null);
  if (!snap || snap.empty) {
    // Fallback without composite index: fetch published and pick max in memory.
    const all = await db.collection(APP_RELEASES).get().catch(() => null);
    if (!all) return null;
    const published = all.docs
      .map((d) => mapRelease(d.id, d.data()))
      .filter((r) => r.published)
      .sort((a, b) => b.versionCode - a.versionCode);
    return published[0] ?? null;
  }
  const doc = snap.docs[0]!;
  return mapRelease(doc.id, doc.data());
}

/**
 * Pure update-decision logic (no IO) — kept separate so it can be unit-tested.
 *  - returns null when there is no update (client already at/above latest)
 *  - { mandatory } otherwise, based on minSupportedVersionCode
 */
export function decideUpdate(
  installedVersionCode: number,
  release: { versionCode: number; minSupportedVersionCode: number } | null,
): { updateAvailable: boolean; mandatory: boolean } {
  if (!release) return { updateAvailable: false, mandatory: false };
  if (installedVersionCode >= release.versionCode) return { updateAvailable: false, mandatory: false };
  return {
    updateAvailable: true,
    mandatory: installedVersionCode < release.minSupportedVersionCode,
  };
}

/**
 * Update check for a client at `installedVersionCode`.
 * Mandatory when the installed version is below the latest release's
 * `minSupportedVersionCode`; optional otherwise. Never blocks a client that
 * meets the minimum.
 */
export async function checkForUpdate(installedVersionCode: number): Promise<UpdateCheckResult> {
  const latest = await getLatestPublishedRelease();
  if (!latest) return { updateAvailable: false, mandatory: false, release: null };
  const decision = decideUpdate(installedVersionCode, latest);
  return { ...decision, release: latest };
}

export interface CreateReleaseInput {
  versionName: string;
  versionCode: number;
  minSupportedVersionCode: number;
  mandatory: boolean;
  description: string;
  releaseNotes: { section: string; items: string[]; link?: string; linkTargetId?: string }[];
  downloadUrl?: string;
  fallbackDownloadUrl?: string;
  bannerUrl?: string;
  sha256?: string;
  published: boolean;
  apkSize?: number;
}

export async function adminListReleases(limit = 50): Promise<AppReleaseView[]> {
  const snap = await firestore()
    .collection(APP_RELEASES)
    .orderBy('versionCode', 'desc')
    .limit(Math.min(limit, 100))
    .get()
    .catch(() => null);
  if (!snap) return [];
  return snap.docs.map((d) => mapRelease(d.id, d.data()));
}

export async function adminCreateRelease(
  admin: { uid: string; email?: string },
  input: CreateReleaseInput,
): Promise<AppReleaseView> {
  const db = firestore();
  // versionCode must be unique.
  const dup = await db.collection(APP_RELEASES).where('versionCode', '==', input.versionCode).limit(1).get().catch(() => null);
  if (dup && !dup.empty) {
    throw new ApiError(409, 'version_code_exists', `A release with versionCode ${input.versionCode} already exists`);
  }
  const ref = db.collection(APP_RELEASES).doc();
  const now = FieldValue.serverTimestamp();
  await ref.set({
    versionName: input.versionName,
    versionCode: input.versionCode,
    minSupportedVersionCode: input.minSupportedVersionCode,
    mandatory: input.mandatory,
    description: input.description,
    releaseNotes: input.releaseNotes,
    downloadUrl: input.downloadUrl ?? '',
    fallbackDownloadUrl: input.fallbackDownloadUrl ?? '',
    bannerUrl: input.bannerUrl ?? '',
    sha256: (input.sha256 ?? '').toLowerCase(),
    published: input.published,
    publishedAt: input.published ? now : null,
    apkSize: input.apkSize ?? 0,
    createdBy: admin.uid,
    createdByEmail: admin.email ?? '',
    createdAt: now,
    updatedAt: now,
  });
  const saved = await ref.get();
  return mapRelease(saved.id, saved.data() ?? {});
}

export async function adminUpdateRelease(
  id: string,
  patch: Partial<CreateReleaseInput>,
): Promise<AppReleaseView> {
  const db = firestore();
  const ref = db.collection(APP_RELEASES).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'release_not_found', 'Release not found');
  if (patch.versionCode !== undefined && patch.versionCode !== snap.data()?.versionCode) {
    const dup = await db.collection(APP_RELEASES).where('versionCode', '==', patch.versionCode).limit(1).get().catch(() => null);
    if (dup && !dup.empty && dup.docs[0]!.id !== id) {
      throw new ApiError(409, 'version_code_exists', `A release with versionCode ${patch.versionCode} already exists`);
    }
  }
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) update[k] = k === 'sha256' ? String(v).toLowerCase() : v;
  }
  if (patch.published === true && snap.data()?.published !== true) update.publishedAt = FieldValue.serverTimestamp();
  await ref.update(update);
  const saved = await ref.get();
  return mapRelease(saved.id, saved.data() ?? {});
}

/** Publish / unpublish a release. */
export async function adminSetReleasePublished(
  id: string,
  published: boolean,
): Promise<AppReleaseView> {
  const ref = firestore().collection(APP_RELEASES).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'release_not_found', 'Release not found');
  const update: Record<string, unknown> = { published, updatedAt: FieldValue.serverTimestamp() };
  if (published && snap.data()?.published !== true) update.publishedAt = FieldValue.serverTimestamp();
  await ref.update(update);
  const saved = await ref.get();
  return mapRelease(saved.id, saved.data() ?? {});
}

export async function adminDeleteRelease(id: string): Promise<void> {
  const ref = firestore().collection(APP_RELEASES).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'release_not_found', 'Release not found');
  await ref.delete();
}