/**
 * Import state persistence for resumable imports
 * Stores progress in ~/.local/state/ewanc26/jasper/imports/ for large exports
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileImportStore } from "@ewanc26/croft-click-core/node";
import type { ImportState, Target } from "../core/types.js";
import { IMPORT_STATE_DIR } from "../core/config.js";
import { getJasperDir, log } from "../utils/logger.js";

/**
 * Get the import state directory path
 */
function getImportStateDir(): string {
  return path.join(getJasperDir(), IMPORT_STATE_DIR);
}

/**
 * Saved imports, one file per export path, in the import state directory.
 */
function importStore() {
  return fileImportStore<ImportState>({
    dir: getImportStateDir(),
    onError: (error) => log.warn(`Failed to save import state: ${error.message}`),
  });
}

/**
 * Create a short hash from export path for filename
 */
function hashExportPath(exportPath: string): string {
  return crypto
    .createHash("sha256")
    .update(path.resolve(exportPath))
    .digest("hex")
    .substring(0, 16);
}

/**
 * Compute SHA-256 hash of export file contents
 */
export async function hashExportContents(exportPath: string): Promise<string> {
  const absolutePath = path.resolve(exportPath);
  const stat = fs.statSync(absolutePath);

  // For directories, hash the posts_1.json file
  if (stat.isDirectory()) {
    const postsJson = findPostsJson(absolutePath);
    if (postsJson) {
      return hashFile(postsJson);
    }
    // Fallback to hashing directory name + mtime
    const mtime = fs.statSync(absolutePath).mtime.getTime();
    return crypto
      .createHash("sha256")
      .update(`${absolutePath}:${mtime}`)
      .digest("hex");
  }

  // For ZIP files, hash the file contents
  return hashFile(absolutePath);
}

/**
 * Find posts_1.json in a directory
 */
function findPostsJson(dir: string): string | null {
  const possiblePaths = [
    path.join(dir, "your_instagram_activity/content/posts_1.json"),
    path.join(dir, "your_instagram_activity/media/posts_1.json"),
    path.join(dir, "content/posts_1.json"),
  ];

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

/**
 * Hash a file's contents
 */
async function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

/**
 * Save import state to disk
 */
export async function saveImportState(state: ImportState): Promise<void> {
  importStore().save(hashExportPath(state.exportPath), state);
  log.debug(`Saved import state for ${state.exportPath}`);
}

/**
 * Load import state from disk
 */
export async function loadImportState(
  exportPath: string,
): Promise<ImportState | null> {
  const state = importStore().load(hashExportPath(exportPath));
  if (!state) {
    return null;
  }

  // Verify the export file still exists
  if (!fs.existsSync(path.resolve(state.exportPath))) {
    log.warn("Export file no longer exists at saved path");
    return null;
  }

  return state;
}

/**
 * Verify export hash matches stored state
 */
export async function verifyExportHash(state: ImportState): Promise<boolean> {
  const currentHash = await hashExportContents(state.exportPath);
  return currentHash === state.exportHash;
}

/**
 * List all stored import states
 */
export async function listImportStates(): Promise<ImportState[]> {
  // Sort by creation date, newest first
  return importStore().list().sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

/**
 * Clear a specific import state
 */
export async function clearImportState(exportPath: string): Promise<boolean> {
  const key = hashExportPath(exportPath);
  const existed = importStore().load(key) !== null;
  importStore().clear(key);
  return existed;
}

/**
 * Clear all import states
 */
export async function clearAllImportStates(): Promise<number> {
  const dir = getImportStateDir();

  if (!fs.existsSync(dir)) {
    return 0;
  }

  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  let cleared = 0;

  for (const file of files) {
    try {
      fs.unlinkSync(path.join(dir, file));
      cleared++;
    } catch {
      // Skip files that can't be deleted
    }
  }

  return cleared;
}

/**
 * Create a new import state
 */
export function createImportState(
  exportPath: string,
  exportHash: string,
  target: Target,
  galleryUri: string,
  galleryTitle: string,
  totalPosts: number,
  _dailyLimit: number,
): ImportState {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);

  return {
    exportPath: path.resolve(exportPath),
    exportHash,
    target,
    galleryUri,
    galleryTitle,
    totalPosts,
    importedTimestamps: [],
    skippedTimestamps: [],
    failedTimestamps: [],
    createdAt: now.toISOString(),
    lastImportAt: null,
    dailyImported: 0,
    dailyResetAt: tomorrow.toISOString(),
  };
}

/**
 * Check if daily limit has been reached
 */
export function isDailyLimitReached(
  state: ImportState,
  dailyLimit: number,
): boolean {
  // Check if we need to reset the daily counter
  const now = new Date();
  const resetAt = new Date(state.dailyResetAt);

  if (now >= resetAt) {
    return false; // New day, limit not reached
  }

  return state.dailyImported >= dailyLimit;
}

/**
 * Update state for a new day (reset daily counter)
 */
export function updateForNewDay(state: ImportState): ImportState {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);

  return {
    ...state,
    dailyImported: 0,
    dailyResetAt: tomorrow.toISOString(),
  };
}

/**
 * Get remaining posts to import
 */
export function getRemainingPosts(state: ImportState): number {
  const imported = new Set(state.importedTimestamps);
  const skipped = new Set(state.skippedTimestamps);
  const failed = new Set(state.failedTimestamps);
  const processed = imported.size + skipped.size + failed.size;
  return state.totalPosts - processed;
}

/**
 * Format state for display
 */
export function formatImportStateSummary(state: ImportState): string {
  const remaining = getRemainingPosts(state);
  const imported = state.importedTimestamps.length;
  const skipped = state.skippedTimestamps.length;
  const failed = state.failedTimestamps.length;

  return [
    `Export: ${path.basename(state.exportPath)}`,
    `Target: ${({ grain: "Grain", spark: "Spark", bluesky: "Bluesky" })[state.target]}`,
    state.target === "grain" && state.galleryTitle
      ? `Gallery: ${state.galleryTitle}`
      : null,
    `Progress: ${imported} imported, ${skipped} skipped, ${failed} failed`,
    `Remaining: ${remaining} posts`,
    `Today: ${state.dailyImported} imported`,
    `Started: ${new Date(state.createdAt).toLocaleDateString()}`,
    state.lastImportAt
      ? `Last import: ${new Date(state.lastImportAt).toLocaleDateString()}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");
}
