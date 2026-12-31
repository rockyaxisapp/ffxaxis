import { useEffect, useRef } from 'react';
import { Alert, Platform } from 'react-native';

import { useAppDialog } from './AppDialog';
import {
  checkForAppUpdate,
  downloadAndVerifyApk,
  installApk,
  type AppRelease,
  type UpdateCheck,
} from '../services/appUpdateService';

/**
 * Runs an in-app update check once on launch (Android only).
 *
 *  - Optional update → "Update Now" / "Later".
 *  - Mandatory update (installed below minSupportedVersionCode) → only "Update Now"
 *    (the dialog cannot be dismissed).
 *  - Downloads the APK with progress, verifies SHA-256, then opens Android's
 *    installer (user must approve; never silently installs).
 */
function releaseSummary(release: AppRelease): string {
  const lines: string[] = [];
  lines.push(`Version ${release.versionName} is available.`);
  if (release.description) lines.push('', release.description);
  for (const note of release.releaseNotes) {
    if (note.items.length === 0 && !note.section) continue;
    lines.push('', `• ${note.section}`);
    for (const item of note.items) lines.push(`   - ${item}`);
  }
  if (release.mandatory) lines.push('', 'This update is required to continue using FFx Axis.');
  return lines.join('\n');
}

export function AppUpdateGate() {
  const { showDialog } = useAppDialog();
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (Platform.OS !== 'android') return;

    (async () => {
      let check: UpdateCheck;
      try {
        check = await checkForAppUpdate();
      } catch {
        // Network unavailable or backend unreachable — don't block startup.
        return;
      }
      if (!check.updateAvailable || !check.release) return;
      const release = check.release;
      const mandatory = check.mandatory;

      const startDownload = async () => {
        try {
          const result = await downloadAndVerifyApk(release, (p) => {
            // Light-touch: progress is shown by the native download UI; we keep the
            // callback available for a custom progress screen if adopted later.
            void p;
          });
          try {
            await installApk(result.uri);
          } catch {
            showDialog(
              'Install the update',
              'The APK was downloaded and verified. Android needs permission to install apps from FFx Axis — enable "Install unknown apps" for FFx Axis in Settings, then try again.',
              [{ text: 'OK' }],
            );
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Download failed.';
          showDialog('Update failed', message, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Retry', onPress: () => { void startDownload(); } },
          ]);
        }
      };

      if (mandatory) {
        showDialog('Update required', releaseSummary(release), [
          { text: 'Update Now', onPress: () => { void startDownload(); } },
        ]);
      } else {
        showDialog('Update available', releaseSummary(release), [
          { text: 'Later', style: 'cancel' },
          { text: 'Update Now', onPress: () => { void startDownload(); } },
        ]);
      }
    })();
    void Alert;
  }, [showDialog]);

  return null;
}