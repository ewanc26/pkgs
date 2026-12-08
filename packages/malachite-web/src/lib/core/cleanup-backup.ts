/**
 * Cleanup backup — browser layer.
 *
 * The web app has no filesystem, so the originals a cleanup run is about to
 * rewrite are offered as a download instead. The document itself is built by
 * the shared core, so it matches the file the CLI writes.
 */
import { buildCleanupBackup, type CleanupPlan } from '@ewanc26/croft-click-core';

/** Download the pre-cleanup records as JSON and return the file name. */
export function downloadCleanupBackup(plan: CleanupPlan): string {
  const backup = buildCleanupBackup(plan);
  const name = `malachite-cleanup-backup-${backup.createdAt.replace(/[:.]/g, '-')}.json`;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(backup, null, 2) + '\n'], { type: 'application/json' })
  );

  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  link.click();
  // Revoking straight away can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return name;
}
