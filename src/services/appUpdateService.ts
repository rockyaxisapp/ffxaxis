import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';

import { getApiBaseUrl } from './apiClient';

/**
 * In-app update checking + APK download/install.
 *
 * Flow:
 *   1. GET /api/app/update?versionCode=<installed> (public, no auth).
 *   2. If update available → show dialog (mandatory if below min supported).
 *   3. Download the APK from downloadUrl (fallback to fallbackDownloadUrl),
 *      with progress, retry and SHA-256 verification.
 *   4. Open Android's official installer for the downloaded APK (user must
 *      approve; the app never silently installs and never executes files).
 */

export interface ReleaseNote {
  section: string;
  items: string[];
  link?: string;
  linkTargetId?: string;
}

export interface AppRelease {
  id: string;
  versionName: string;
  versionCode: number;
  minSupportedVersionCode: number;
  mandatory: boolean;
  description: string;
  releaseNotes: ReleaseNote[];
  downloadUrl: string;
  fallbackDownloadUrl: string;
  bannerUrl: string;
  sha256: string;
  published: boolean;
}

export interface UpdateCheck {
  updateAvailable: boolean;
  mandatory: boolean;
  release: AppRelease | null;
}

/** Installed version code from the native app metadata. */
export function getInstalledVersionCode(): number {
  try {
    // expo-application exposes nativeVersionCode on Android as a string.
    const raw = (Application as unknown as { nativeBuildVersion?: string; nativeVersionCode?: string }).nativeVersionCode
      ?? (Application as unknown as { nativeBuildVersion?: string }).nativeBuildVersion
      ?? '0';
    const code = Number.parseInt(String(raw), 10);
    return Number.isFinite(code) ? code : 0;
  } catch {
    return 0;
  }
}

/** Installed version name (e.g. "1.0.0"). */
export function getInstalledVersionName(): string {
  try {
    return Application.nativeApplicationVersion ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export async function checkForAppUpdate(): Promise<UpdateCheck> {
  const base = getApiBaseUrl();
  const versionCode = getInstalledVersionCode();
  const versionName = getInstalledVersionName();
  const res = await fetch(
    `${base}/api/app/update?versionCode=${encodeURIComponent(String(versionCode))}&versionName=${encodeURIComponent(versionName)}`,
    { headers: { Accept: 'application/json' } },
  );
  const payload = (await res.json().catch(() => null)) as
    | { ok?: boolean; data?: UpdateCheck }
    | null;
  if (!res.ok || !payload?.ok || !payload.data) {
    throw new Error('Could not check for updates.');
  }
  return payload.data;
}

/* ------------------------------------------------------------------ */
/* Download + checksum                                                  */
/* ------------------------------------------------------------------ */

export interface DownloadProgress {
  /** 0..1 */
  progress: number;
  bytes: number;
  total: number;
}

export interface DownloadApkResult {
  uri: string;
  sha256: string;
  size: number;
}

const DOWNLOAD_DIR = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? ''}apk-updates/`;

function ensureDir(): void {
  try {
    FileSystem.makeDirectoryAsync(DOWNLOAD_DIR, { intermediates: true }).catch(() => undefined);
  } catch {
    // ignore
  }
}

/** Downloads the APK from a URL with progress callbacks. */
async function downloadFrom(
  url: string,
  fileName: string,
  onProgress?: (p: DownloadProgress) => void,
): Promise<{ uri: string }> {
  ensureDir();
  const uri = `${DOWNLOAD_DIR}${fileName}`;
  const resumable = FileSystem.createDownloadResumable(
    url,
    uri,
    {},
    (data) => {
      const total = data.totalBytesExpectedToWrite || 1;
      onProgress?.({ progress: Math.min(1, data.totalBytesWritten / total), bytes: data.totalBytesWritten, total });
    },
  );
  const result = await resumable.downloadAsync();
  if (!result || !result.uri) throw new Error('Download failed');
  return { uri: result.uri };
}

/** Decodes a base64 string to a byte array. */
export function base64ToBytes(base64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const b1 = chars.indexOf(clean[i] ?? 'A');
    const b2 = chars.indexOf(clean[i + 1] ?? 'A');
    const b3 = chars.indexOf(clean[i + 2] ?? '=');
    const b4 = chars.indexOf(clean[i + 3] ?? '=');
    bytes.push((b1 << 2) | (b2 >> 4));
    if (b3 >= 0) bytes.push(((b2 & 15) << 4) | (b3 >> 2));
    if (b4 >= 0) bytes.push(((b3 & 3) << 6) | b4);
  }
  return new Uint8Array(bytes);
}

/** Native SHA-256 (hex) of the APK's raw bytes via expo-crypto. */
async function sha256OfFile(uri: string): Promise<string> {
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const bytes = base64ToBytes(base64);
  const digest = await Crypto.digest(
    Crypto.CryptoDigestAlgorithm.SHA256,
    bytes as unknown as ArrayBuffer,
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Downloads + verifies the APK. Tries the primary URL, then the fallback URL.
 * Verifies the SHA-256 against `expectedSha256` (when provided).
 */
export async function downloadAndVerifyApk(
  release: Pick<AppRelease, 'versionName' | 'downloadUrl' | 'fallbackDownloadUrl' | 'sha256'>,
  onProgress?: (p: DownloadProgress) => void,
): Promise<DownloadApkResult> {
  const fileName = `ffx-axis-${release.versionName.replace(/[^a-zA-Z0-9._-]/g, '_')}.apk`;
  const urls = [release.downloadUrl, release.fallbackDownloadUrl].filter((u) => typeof u === 'string' && u.length > 0);
  if (urls.length === 0) throw new Error('No download URL is configured for this release.');

  let lastError: unknown = null;
  for (const url of urls) {
    try {
      const { uri } = await downloadFrom(url, fileName, onProgress);
      const info = await FileSystem.getInfoAsync(uri);
      const size = (info as { size?: number }).size ?? 0;
      let sha = '';
      if (release.sha256) {
        sha = await sha256OfFile(uri);
        if (sha.toLowerCase() !== release.sha256.toLowerCase()) {
          throw new Error('The downloaded file failed the integrity check (SHA-256 mismatch).');
        }
      }
      return { uri, sha256: sha, size };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Download failed. Please try again.');
}

/**
 * Opens Android's official package installer for the downloaded APK.
 * Requires the user to allow "Install unknown apps" for FFx Axis.
 */
export async function installApk(uri: string): Promise<void> {
  if (Platform.OS !== 'android') throw new Error('In-app APK installation is only supported on Android.');
  const contentUri = await FileSystem.getContentUriAsync(uri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
    type: 'application/vnd.android.package-archive',
  });
}