/**
 * Browser-compatible functions for Jasper
 * Used by jasper-web to run the import pipeline in-browser
 */

import { withRateLimitRetry, type RateLimitHooks } from "./pds.js";
export type { RateLimitHooks } from "./pds.js";
import {
  BlobReader,
  BlobWriter,
  TextWriter,
  ZipReader,
  type FileEntry,
} from "@zip.js/zip.js";
import type {
  InstagramExportPost,
  ParsedPost,
  ParsedMedia,
} from "../core/types.js";
import { browserLog as log } from "./browser-logger.js";
import { fixFacebookEncoding } from "./encoding.js";
import {
  getPostCaption,
  getPostTimestamp,
  normalizeExportPosts,
} from "./export-format.js";
import { RateLimiter } from "@ewanc26/croft-click-core";
import {
  publishPhoto,
  publishGrainPost,
  createGallery,
  createGalleryItem,
  getExistingGalleries,
  getExistingPhotos,
  type PhotoInput,
} from "./publisher.js";
import {
  galleryTitleForPost,
  galleryDescriptionForPost,
} from "../core/gallery.js";
import { getExistingSparkPosts, publishSparkPost } from "./spark-publisher.js";
import { readSparkMedia } from "./spark-media.js";
import {
  publishSparkStory,
  publishSparkVideoStory,
  getExistingSparkStories,
} from "./spark-story-publisher.js";
import {
  uploadSparkVideo,
  publishSparkVideoPost,
} from "./spark-video-publisher.js";
import type { Client } from '@atproto/lex';
import { com } from '@bsky/sdk/lexicons';
import type { Target } from "../core/types.js";
import { config, GRAIN_GALLERY_ITEM_COLLECTION } from "../core/config.js";
import {
  getImageDimensionsBrowser,
  getVideoDimensionsBrowser,
} from "./browser-image-utils.js";
import type { BrowserImportState } from "./browser-import-state.js";
import {
  saveBrowserImportState,
  loadBrowserImportState,
  loadBrowserImportStateFor,
  clearBrowserImportState,
  fileMatchesState,
  createBrowserImportState,
  isBrowserDailyLimitReached,
  updateBrowserForNewDay,
  getBrowserRemainingPosts,
  formatBrowserImportStateSummary,
  stateBelongsTo,
} from "./browser-import-state.js";

// Re-export browser import state functions and types
export {
  saveBrowserImportState,
  loadBrowserImportState,
  loadBrowserImportStateFor,
  clearBrowserImportState,
  fileMatchesState,
  createBrowserImportState,
  isBrowserDailyLimitReached,
  updateBrowserForNewDay,
  getBrowserRemainingPosts,
  formatBrowserImportStateSummary,
  stateBelongsTo,
  type BrowserImportState,
};

export type { Target } from "../core/types.js";
export { TARGETS, type TargetOffering } from "../core/offerings.js";

/**
 * Gallery info for selection UI
 */
export interface GalleryInfo {
  uri: string;
  title: string;
  createdAt: string;
  itemCount?: number;
}

/**
 * Orphan photo info
 */
export interface OrphanPhoto {
  uri: string;
  createdAt: string;
}

/**
 * Get the file extension from a path
 */
function getExtension(filePath: string): string {
  // Browser-safe: get extension without Node.js path module
  const lastDot = filePath.lastIndexOf(".");
  return lastDot === -1 ? "" : filePath.slice(lastDot).toLowerCase();
}

/**
 * Check if a file is a video
 */
function isVideo(filePath: string): boolean {
  const ext = getExtension(filePath);
  return ext === ".mp4" || ext === ".mov";
}

/**
 * Determine media type from path
 */
function getMediaType(filePath: string): "image" | "video" {
  if (isVideo(filePath)) return "video";
  return "image";
}

/**
 * What an export holds, without unpacking any photo or video. Posts whose media
 * is not in this ZIP are marked as skipped, as an import would skip them.
 * `unreadable` counts entries the parser could make nothing of. Like the import,
 * this reads one posts file and one stories file.
 */
export async function previewExport(
  file: File,
): Promise<{ posts: ParsedPost[]; unreadable: number }> {
  // No web workers: a strict content security policy refuses them.
  const options = { useWebWorkers: false };
  const zipReader = new ZipReader(new BlobReader(file), options);
  try {
    const entries = (await zipReader.getEntries()) as FileEntry[];
    const postsEntry = findPostsJsonInZip(entries);
    if (!postsEntry) {
      throw new Error(
        "posts_1.json not found in ZIP archive. Ask Instagram for your data in JSON format, not HTML.",
      );
    }
    const posts: ParsedPost[] = [];
    let unreadable = 0;
    const read = async (entry: FileEntry, isStory: boolean) => {
      const text = await entry.getData(new TextWriter(), options);
      const name = isStory ? "stories" : "posts_1";
      let data: unknown;
      try {
        data = JSON.parse(fixFacebookEncoding(text));
      } catch {
        // The parser's own message can quote the file.
        throw new Error(`The ${name} file in this export is not valid JSON.`);
      }
      // Count the file's own entries: the parser drops some before reading them.
      const single = data as Record<string, unknown> | null;
      const list = Array.isArray(data)
        ? data
        : single && !single.media && !single.uri
          ? Object.values(single).find(Array.isArray)
          : undefined;
      let parsed: ParsedPost[];
      try {
        parsed = parsePostsJson(text, isStory);
      } catch {
        throw new Error(`The ${name} file in this export is not laid out as expected.`);
      }
      const total = list ? list.length : 1;
      posts.push(...parsed);
      unreadable += total - parsed.length;
    };
    await read(postsEntry, false);
    const storiesEntry = findStoriesJsonInZip(entries);
    if (storiesEntry) await read(storiesEntry, true);

    // Every trailing part of every entry name, to match as `findMediaInZip` does.
    const names = new Set<string>();
    for (const { filename } of entries) {
      for (let at = 0; at >= 0; at = filename.indexOf("/", at) + 1 || -1) {
        names.add(filename.slice(at));
      }
    }
    for (const post of posts) {
      const missing = post.media.find((media) => !names.has(media.originalUri));
      if (missing) {
        post.skipped = true;
        post.skipReason = `Media file missing: ${missing.originalUri}`;
      }
    }
    return { posts, unreadable };
  } finally {
    await zipReader.close();
  }
}

/**
 * Parse Instagram export from a File (browser)
 */
export async function parseExportFromFile(file: File): Promise<ParsedPost[]> {
  log.info(`Reading ZIP file: ${file.name}`);

  const zipReader = new ZipReader(new BlobReader(file));
  const entries = (await zipReader.getEntries()) as FileEntry[];

  // Find posts_1.json
  const postsEntry = findPostsJsonInZip(entries);
  if (!postsEntry) {
    await zipReader.close();
    throw new Error("posts_1.json not found in ZIP archive");
  }

  log.debug(`Found posts_1.json at: ${postsEntry.filename}`);

  // Extract and parse posts
  const postsText = await postsEntry.getData(new TextWriter());
  const posts = parsePostsJson(postsText);

  // Find and parse stories_1.json (optional)
  const storiesEntry = findStoriesJsonInZip(entries);
  if (storiesEntry) {
    log.debug(`Found stories_1.json at: ${storiesEntry.filename}`);
    const storiesText = await storiesEntry.getData(new TextWriter());
    const stories = parsePostsJson(storiesText, true);
    posts.push(...stories);
    log.info(`Found ${stories.length} stories`);
  }

  // Load media data for each post (images and videos)
  for (const post of posts) {
    if (post.skipped) continue;

    for (const media of post.media) {
      try {
        const mediaEntry = findMediaInZip(entries, media.originalUri);
        if (mediaEntry) {
          media.data = await mediaEntry.getData(new BlobWriter());
        } else {
          log.warn(`Media file not found: ${media.originalUri}`);
          post.skipped = true;
          post.skipReason = `Media file missing: ${media.originalUri}`;
        }
      } catch (error) {
        log.error(`Failed to load media ${media.originalUri}: ${error}`);
        post.skipped = true;
        post.skipReason = `Failed to load media: ${error}`;
      }
    }
  }

  await zipReader.close();

  const validPosts = posts.filter((p) => !p.skipped);
  log.info(`Parsed ${validPosts.length} posts from ZIP`);
  return validPosts;
}

/**
 * Find posts_1.json in the ZIP entries
 */
import { POSTS_JSON_PATHS, STORIES_JSON_PATHS } from "../core/config.js";

/**
 * Find posts_1.json in the ZIP entries using known possible paths
 */
function findPostsJsonInZip(entries: FileEntry[]): FileEntry | null {
  // Try known paths first
  for (const path of POSTS_JSON_PATHS) {
    const entry = entries.find(e => e.filename.endsWith(path));
    if (entry) return entry;
  }
  // Fallback: any entry ending with posts_1.json
  return entries.find(e => e.filename.endsWith("posts_1.json")) || null;
}

/**
 * Find stories_1.json in the ZIP entries using known possible paths
 */
function findStoriesJsonInZip(entries: FileEntry[]): FileEntry | null {
  for (const path of STORIES_JSON_PATHS) {
    const entry = entries.find(e => e.filename.endsWith(path));
    if (entry) return entry;
  }
  return entries.find(
    e =>
      (e.filename.endsWith("/stories_1.json") || e.filename.endsWith("/stories.json")) &&
      !e.filename.includes("past_instagram_insights"),
  ) || null;
}

/**
 * Find a media file in the ZIP entries
 */
function findMediaInZip(
  entries: FileEntry[],
  relativePath: string,
): FileEntry | null {
  // Instagram exports have media in various subdirectories
  // Try different possible paths
  const possiblePaths = [
    relativePath,
    `media/${relativePath}`,
    `photos/${relativePath}`,
    `videos/${relativePath}`,
  ];

  for (const path of possiblePaths) {
    for (const entry of entries) {
      if (entry.filename === path || entry.filename.endsWith(`/${path}`)) {
        return entry;
      }
    }
  }

  return null;
}

/**
 * Parse posts_1.json or stories_1.json content
 */
function parsePostsJson(postsText: string, isStory = false): ParsedPost[] {
  log.debug(isStory ? "Parsing stories_1.json" : "Parsing posts_1.json");

  // Fix encoding issues
  const fixedText = fixFacebookEncoding(postsText);

  let rawPosts: InstagramExportPost[];
  try {
    rawPosts = normalizeExportPosts(JSON.parse(fixedText));
  } catch (error) {
    throw new Error(`Failed to parse ${isStory ? "stories" : "posts"}_1.json: ${error}`);
  }

  log.debug(`Found ${rawPosts.length} raw ${isStory ? "stories" : "posts"}`);

  const posts: ParsedPost[] = [];

  for (const rawPost of rawPosts) {
    try {
      const post = parsePost(rawPost, isStory);
      if (post) {
        posts.push(post);
      }
    } catch (error) {
      log.warn(`Failed to parse ${isStory ? "story" : "post"}: ${error}`);
    }
  }

  return posts;
}

/**
 * Parse a single Instagram post
 */
function parsePost(rawPost: InstagramExportPost, isStory = false): ParsedPost | null {
  // Skip if no media
  if (!rawPost.media || rawPost.media.length === 0) {
    return null;
  }

  // Use the post timestamp, falling back to the first media item's
  const timestamp = new Date(getPostTimestamp(rawPost) * 1000);

  // Generate ID from timestamp
  const id = timestamp.toISOString();

  const media: ParsedMedia[] = [];

  for (const rawMedia of rawPost.media) {
    const mediaItem: ParsedMedia = {
      path: rawMedia.uri,
      type: getMediaType(rawMedia.uri),
      originalUri: rawMedia.uri,
      timestamp: new Date(rawMedia.creation_timestamp * 1000),
    };

    // In browser, we load data later from ZIP
    media.push(mediaItem);
  }

  return {
    id,
    caption: getPostCaption(rawPost),
    createdAt: timestamp,
    media,
    isStory,
  };
}

/**
 * Browser-compatible publishPhoto that accepts Blob
 */
export async function publishPhotoFromBlob(
  client: Client,
  imageBlob: Blob,
  aspectRatio: { width: number; height: number },
  createdAt: string,
  alt?: string,
  dryRun = false,
): Promise<{ success: boolean; uri?: string; cid?: string; error?: string }> {
  // Convert Blob to Uint8Array
  const arrayBuffer = await imageBlob.arrayBuffer();
  const uint8Array = new Uint8Array(arrayBuffer);

  return publishPhoto(client, uint8Array, aspectRatio, createdAt, alt, dryRun);
}

/**
 * Fetch user's existing galleries
 */
export async function fetchUserGalleries(client: Client): Promise<GalleryInfo[]> {
  const galleries = await getExistingGalleries(client);
  return galleries.map((g) => ({
    uri: g.uri,
    title: g.title,
    createdAt: g.createdAt,
  }));
}

/**
 * Create a new gallery
 */
export async function createNewGallery(
  client: Client,
  title: string,
  description?: string,
  dryRun = false,
  createdAt?: string,
): Promise<{ success: boolean; uri?: string; error?: string }> {
  const result = await createGallery(
    client,
    title,
    description,
    dryRun,
    createdAt,
  );
  return { success: result.success, uri: result.uri, error: result.error };
}

/**
 * Find orphan photos (photos not in any gallery)
 * These would be from imports before the gallery fix
 */
export async function fetchOrphanPhotos(client: Client): Promise<OrphanPhoto[]> {
  const orphans: OrphanPhoto[] = [];

  try {
    // Get all gallery items to cross-reference
    const galleryItemUris = new Set<string>();
    let cursor: string | undefined;
    do {
      const result: any = await client.call(com.atproto.repo.listRecords, {
        repo: client.assertDid!,
        collection: GRAIN_GALLERY_ITEM_COLLECTION,
        limit: 100,
        cursor,
      });

      for (const record of result.records) {
        const value = record.value as { item?: string };
        if (value.item) {
          galleryItemUris.add(value.item);
        }
      }

      cursor = result.cursor;
    } while (cursor);

    // Find photos not in any gallery
    cursor = undefined;
    do {
      const result: any = await client.call(com.atproto.repo.listRecords, {
        repo: client.assertDid!,
        collection: "social.grain.photo",
        limit: 100,
        cursor,
      });

      for (const record of result.records) {
        if (!galleryItemUris.has(record.uri)) {
          const value = record.value as { createdAt?: string };
          orphans.push({
            uri: record.uri,
            createdAt: value.createdAt || "",
          });
        }
      }

      cursor = result.cursor;
    } while (cursor);
  } catch (error) {
    log.error(`Failed to fetch orphan photos: ${error}`);
  }

  return orphans.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

/**
 * Add orphan photos to a gallery
 */
export async function organizeOrphanPhotos(
  client: Client,
  galleryUri: string,
  orphanUris: string[],
  dryRun = false,
  onProgress?: (current: number, total: number) => void,
  onLog?: (level: string, message: string) => void,
  hooks: RateLimitHooks = {},
): Promise<{ success: number; errors: number }> {
  client = withRateLimitRetry(client, new RateLimiter(), hooks);
  const logger = onLog
    ? {
        info: (msg: string) => onLog("info", msg),
        warn: (msg: string) => onLog("warn", msg),
        error: (msg: string) => onLog("error", msg),
        debug: (msg: string) => onLog("debug", msg),
      }
    : log;

  let success = 0;
  let errors = 0;
  let firstPosition: number;
  try {
    firstPosition = await nextGalleryPosition(client, galleryUri);
  } catch (error) {
    // A stop during a rate limit wait is not a failure.
    if (hooks.isCancelled?.()) return { success, errors };
    throw error;
  }

  for (let i = 0; i < orphanUris.length; i++) {
    if (hooks.isCancelled?.()) break;
    const photoUri = orphanUris[i];
    onProgress?.(i + 1, orphanUris.length);

    // Extract createdAt from photo URI's rkey (TID)
    const createdAt = new Date().toISOString(); // Fallback

    try {
      logger.info(`Adding photo to gallery...`);
      const result = await createGalleryItem(
        client,
        galleryUri,
        photoUri,
        firstPosition + i,
        createdAt,
        dryRun,
      );

      if (result.success) {
        success++;
      } else {
        errors++;
        logger.error(`Failed: ${result.error}`);
      }
    } catch (error) {
      errors++;
      logger.error(`Error: ${error}`);
    }
  }

  return { success, errors };
}

/** A post and a story can share a time, so progress keeps them apart. */
function progressKey(post: ParsedPost): string {
  const time = post.createdAt.toISOString();
  return post.isStory ? `story:${time}` : time;
}

/**
 * Stories used to be saved under the plain time. Where only a story has that
 * time, rename the entry, or it would be checked and counted a second time.
 */
function renameOldStoryKeys(state: BrowserImportState, posts: ParsedPost[]): void {
  const times = (story: boolean) =>
    new Set(posts.filter((p) => Boolean(p.isStory) === story).map((p) => p.createdAt.toISOString()));
  const feed = times(false);
  const stories = times(true);
  const rename = (keys: string[]) =>
    keys.map((key) => (stories.has(key) && !feed.has(key) ? `story:${key}` : key));
  state.importedTimestamps = rename(state.importedTimestamps);
  state.skippedTimestamps = rename(state.skippedTimestamps);
  state.failedTimestamps = rename(state.failedTimestamps);
}

/** The position after the last item already in a gallery. */
async function nextGalleryPosition(client: Client, galleryUri: string): Promise<number> {
  let next = 0;
  let cursor: string | undefined;
  do {
    const result: any = await client.call(com.atproto.repo.listRecords, {
      repo: client.assertDid!,
      collection: GRAIN_GALLERY_ITEM_COLLECTION,
      limit: 100,
      cursor,
    });
    for (const record of result.records) {
      const value = record.value as { gallery?: string; position?: number };
      if (value.gallery === galleryUri) next = Math.max(next, (value.position ?? 0) + 1);
    }
    cursor = result.cursor;
  } while (cursor);
  return next;
}

/**
 * Image dimensions helper for browser Blobs
 */
async function getImageDimensionsFromBlob(
  blob: Blob,
): Promise<{ width: number; height: number }> {
  const arrayBuffer = await blob.arrayBuffer();
  const uint8Array = new Uint8Array(arrayBuffer);
  return getImageDimensionsBrowser(uint8Array);
}

/**
 * Run the full import process in browser
 * Creates one Grain gallery per Instagram post, unless a gallery URI is given
 * for the legacy single-gallery behaviour. Supports batch limiting, state
 * persistence, and alt text override.
 */
export async function runImport(
  client: Client,
  file: File,
  dryRun: boolean,
  galleryUri: string | null,
  batchSize: number = 800,
  altOverride?: string,
  onProgress?: (current: number, total: number) => void,
  onLog?: (level: string, message: string) => void,
  existingState?: BrowserImportState,
  onStateUpdate?: (state: BrowserImportState) => void,
  target: Target = "grain",
  reverseOrder: boolean = false,
  totalLimit?: number,
  hooks: RateLimitHooks = {},
): Promise<{
  success: number;
  errors: number;
  photosImported: number;
  galleryItemsCreated: number;
  state?: BrowserImportState;
  dailyLimitReached?: boolean;
}> {
  const logger = onLog
    ? {
        info: (msg: string) => onLog("info", msg),
        warn: (msg: string) => onLog("warn", msg),
        error: (msg: string) => onLog("error", msg),
      }
    : log;

  // Progress saved for one account says nothing about another.
  const resumable =
    existingState &&
    stateBelongsTo(existingState, client.assertDid!) &&
    (existingState.target ?? "grain") === target
      ? existingState
      : undefined;

  const rateLimiter = new RateLimiter();
  client = withRateLimitRetry(client, rateLimiter, {
    ...hooks,
    onWait: (info) => {
      if (info.remainingSeconds === info.totalWaitSeconds) {
        logger.warn(`${info.reason}. Resuming at ${new Date(info.resumeAt).toLocaleTimeString()}.`);
      }
      hooks.onWait?.(info);
    },
  });

  try {
    logger.info("Parsing Instagram export...");
    const posts = await parseExportFromFile(file);

    const validPosts = posts.filter((p) => !p.skipped);
    logger.info(`Found ${validPosts.length} posts to import`);

    // Check for existing photos/posts to skip duplicates
    logger.info(
      `Checking for existing ${target === "spark" ? "Spark posts" : "photos"}...`,
    );
    let existingPhotos: Set<string>;
    let existingStories: Set<string>;
    try {
      existingPhotos =
        target === "spark"
          ? await getExistingSparkPosts(client)
          : await getExistingPhotos(client);
      existingStories =
        target === "spark"
          ? await getExistingSparkStories(client)
          : new Set<string>();
    } catch (error) {
      // A stop during a rate limit wait is not a failed import.
      if (!hooks.isCancelled?.()) throw error;
      logger.warn(
        resumable
          ? "Import stopped. Your earlier progress is safe."
          : "Import stopped before anything was imported.",
      );
      return { success: 0, errors: 0, photosImported: 0, galleryItemsCreated: 0, state: resumable };
    }
    logger.info(
      `Found ${existingPhotos.size} existing ${target === "spark" ? "posts" : "photos"}${existingStories.size > 0 ? `, ${existingStories.size} stories` : ""}`,
    );

    // Initialize or resume state
    let state: BrowserImportState | undefined;
    let galleryTitle = "Unknown Gallery";
    // A gallery is one post in Grain, so an import without an explicitly
    // selected gallery creates one gallery per Instagram post.
    const perPostGalleries = target === "grain" && !galleryUri;

    if (resumable && resumable.galleryUri === (galleryUri ?? "")) {
      state = resumable;
      galleryTitle = resumable.galleryTitle;

      // Check if new day - reset daily counter
      if (new Date() >= new Date(state.dailyResetAt)) {
        state = updateBrowserForNewDay(state);
      }

      // Check if daily limit already reached
      if (isBrowserDailyLimitReached(state, batchSize)) {
        logger.warn(
          `Daily limit of ${batchSize} already reached for this session.`,
        );
        logger.warn(
          `Resets at: ${new Date(state.dailyResetAt).toLocaleString()}`,
        );
        return {
          success: 0,
          errors: 0,
          photosImported: 0,
          galleryItemsCreated: 0,
          state,
          dailyLimitReached: true,
        };
      }

      renameOldStoryKeys(state, validPosts);

      logger.info(
        `Resuming import: ${state.importedTimestamps.length} already imported`,
      );
    } else if (galleryUri) {
      // Try to get gallery title
      const galleries = await getExistingGalleries(client);
      const gallery = galleries.find((g) => g.uri === galleryUri);
      galleryTitle = gallery?.title || "Unknown Gallery";

      if (!dryRun) {
        state = createBrowserImportState(
          file,
          galleryUri,
          galleryTitle,
          validPosts.length,
          batchSize,
          target,
          client.assertDid,
        );
        saveBrowserImportState(state);
      }
    } else if ((perPostGalleries || target === "spark") && !dryRun) {
      galleryTitle = "";
      state = createBrowserImportState(
        file,
        "",
        "",
        validPosts.length,
        batchSize,
        target,
        client.assertDid,
      );
      saveBrowserImportState(state);
    }

    // Filter out already processed posts
    let postsToProcess = validPosts;
    if (state) {
      // Failed posts are tried again: one bad upload should not drop a post.
      // The failed list wins, as a post and a story can share a time.
      const processedSet = new Set([
        ...state.importedTimestamps,
        ...state.skippedTimestamps,
      ]);
      for (const failed of state.failedTimestamps) processedSet.delete(failed);
      postsToProcess = validPosts.filter((p) => !processedSet.has(progressKey(p)));
      logger.info(`${postsToProcess.length} posts remaining to import`);
    }

    // Apply reverse order if requested (newest first instead of oldest first)
    if (reverseOrder) {
      postsToProcess = [...postsToProcess].reverse();
      logger.info("Processing in reverse order (newest first)");
    }

    // Untried posts go first, so ones that keep failing cannot fill a limit.
    if (state) {
      const failed = new Set(state.failedTimestamps);
      const rank = (p: ParsedPost) => Number(failed.has(progressKey(p)));
      postsToProcess = [...postsToProcess].sort((x, y) => rank(x) - rank(y));
    }

    // Apply total limit if set
    if (totalLimit && totalLimit > 0 && postsToProcess.length > totalLimit) {
      postsToProcess = postsToProcess.slice(0, totalLimit);
      logger.info(`Limited to ${totalLimit} total posts`);
    }

    let photosImported = 0;
    let galleryItemsCreated = 0;
    let errors = 0;
    let batchCount = state?.dailyImported ?? 0;
    let dailyLimitReached = false;

    // A legacy single-gallery import carries on after the photos already there.
    let galleryPosition = state?.importedTimestamps.length ?? 0;

    // Helper for alt text
    const getAltText = (caption?: string): string => {
      if (altOverride) return altOverride;
      return caption || "";
    };

    // Track progress for state updates
    const trackProgress = (
      timestamp: string,
      status: "imported" | "skipped" | "failed",
    ) => {
      // A dry run imports nothing, so it must not mark anything as done.
      if (!state || dryRun) return;
      // Stopping mid-request is not a failure: leave the item for the resume.
      if (status === "failed" && hooks.isCancelled?.()) return;

      // A post tried again leaves the failed list until it fails again.
      state.failedTimestamps = state.failedTimestamps.filter((t) => t !== timestamp);

      if (status === "imported") {
        state.importedTimestamps.push(timestamp);
        state.dailyImported++;
        state.lastImportAt = new Date().toISOString();
      } else if (status === "skipped") {
        state.skippedTimestamps.push(timestamp);
      } else {
        state.failedTimestamps.push(timestamp);
      }

      // Save after every post. A save every 10 would let a crash lose up to 9
      // imported posts from the checkpoint, and the resume would publish them again.
      saveBrowserImportState(state);
      onStateUpdate?.(state);
    };

    for (let i = 0; i < postsToProcess.length; i++) {
      if (hooks.isCancelled?.()) {
        logger.warn("Import stopped. Progress saved.");
        break;
      }
      const post = postsToProcess[i];
      const timestamp = post.createdAt.toISOString();
      const key = progressKey(post);

      // Skip duplicates (check against the right dedup set)
      const isStory = post.isStory ?? false;
      const dedupSet =
        target === "spark" && isStory ? existingStories : existingPhotos;
      if (dedupSet.has(timestamp)) {
        trackProgress(key, "skipped");
        logger.info(
          `Skipping duplicate ${isStory ? "story" : "post"}: ${timestamp}`,
        );
        continue;
      }

      // Skip stories for Grain (not supported)
      if (target === "grain" && isStory) {
        trackProgress(key, "skipped");
        logger.info(
          `Skipping story (Grain does not support stories): ${timestamp}`,
        );
        continue;
      }

      // Skip video posts for Grain (not supported)
      if (target === "grain" && post.media.some((m) => m.type === "video")) {
        trackProgress(key, "skipped");
        logger.info(
          `Skipping video post (Grain does not support videos): ${timestamp}`,
        );
        continue;
      }

      // Check batch/daily limit
      if (batchCount >= batchSize) {
        logger.warn(
          `Reached daily limit of ${batchSize}. Stopping to avoid rate limits.`,
        );
        logger.warn("Progress saved. Carry on tomorrow.");
        dailyLimitReached = true;

        // Save final state
        if (state) {
          saveBrowserImportState(state);
          onStateUpdate?.(state);
        }
        break;
      }

      onProgress?.(i + 1, postsToProcess.length);

      // Wait for rate-limit permit before publishing to ATProto
      await rateLimiter.waitForPermit(1, hooks.isCancelled, hooks.onWait, hooks.retryNow);
      hooks.onResume?.();
      if (hooks.isCancelled?.()) break;

      if (target === "spark") {
        try {
          const media = await readSparkMedia(post, getAltText(post.caption));
          let result: { success: boolean; error?: string };
          if (media.kind === "images") {
            result = isStory
              ? await publishSparkStory(client, media.images, timestamp, dryRun)
              : await publishSparkPost(client, media.images, timestamp, post.caption, dryRun);
          } else {
            // A dry run sends nothing to the account, video included.
            const upload = dryRun
              ? { success: true, blob: {} as never, error: undefined }
              : await uploadSparkVideo(client, new Uint8Array(await media.data.arrayBuffer()), "video/mp4");
            if (!upload.success || !upload.blob) throw new Error(upload.error);
            const aspectRatio = await getVideoDimensionsBrowser(media.data);
            result = isStory
              ? await publishSparkVideoStory(client, upload.blob, getAltText(post.caption), aspectRatio, timestamp, dryRun)
              : await publishSparkVideoPost(client, upload.blob, getAltText(post.caption), aspectRatio, timestamp, post.caption, dryRun);
          }
          if (!result.success) throw new Error(result.error);
          photosImported++;
          batchCount++;
          trackProgress(key, "imported");
        } catch (error) {
          // A stop or a lost sign-in leaves the post for the next run.
          if (hooks.isCancelled?.()) break;
          errors++;
          trackProgress(key, "failed");
          logger.error(`Failed to publish ${isStory ? "story" : "post"} ${timestamp}: ${error}`);
        }
        continue;
      }

      // Photos for this post only, so a gallery can be created before they
      // enter the shared applyWrites batch.
      const grainPostPhotos: PhotoInput[] = [];
      let unreadablePhoto = false;

      for (const media of post.media) {
          // Grain: batch-collect photo for applyWrites
          if (media.type === "image" && media.data && media.data.size > config.MAX_IMAGE_SIZE) {
            // Nothing here can resize it; the command-line tool does.
            unreadablePhoto = true;
            logger.error(`A photo is over Grain's 1 MB limit, so its post was not imported: ${media.originalUri}`);
          } else if (media.type === "image" && media.data) {
            try {
              const dims = await getImageDimensionsFromBlob(media.data);

              grainPostPhotos.push({
                imageData: new Uint8Array(await media.data.arrayBuffer()),
                aspectRatio: dims,
                createdAt: timestamp,
                alt: getAltText(post.caption),
              });

            } catch (error) {
              unreadablePhoto = true;
              logger.error(`Error processing image: ${error}`);
            }
          }
      }

      // Grain treats a gallery as a post, so each imported post gets its own
      // gallery holding that post's photos. An explicit galleryUri (legacy
      // single-gallery import) still overrides this. A post goes in whole or
      // not at all: part of one would be taken for all of it on a resume.
      if (target === "grain" && (grainPostPhotos.length > 0 || unreadablePhoto)) {
        if (unreadablePhoto) {
          errors += post.media.length;
          trackProgress(key, "failed");
          continue;
        }
        const title = galleryTitleForPost(post.caption, post.createdAt);
        try {
          await publishGrainPost(
            client,
            grainPostPhotos,
            galleryUri
              ? { uri: galleryUri, firstPosition: galleryPosition }
              : { title, description: galleryDescriptionForPost(post.caption) },
            timestamp,
            { dryRun, isCancelled: hooks.isCancelled },
          );
        } catch (error) {
          if (hooks.isCancelled?.()) break;
          errors += grainPostPhotos.length;
          trackProgress(key, "failed");
          logger.error(`Failed to publish post: ${error}`);
          continue;
        }
        for (let n = 0; n < grainPostPhotos.length; n++) trackProgress(key, "imported");
        galleryPosition += grainPostPhotos.length;
        photosImported += grainPostPhotos.length;
        galleryItemsCreated += grainPostPhotos.length;
        batchCount += grainPostPhotos.length;
        logger.info(`Imported ${grainPostPhotos.length} photo(s): ${title}`);
      }
    }

    // Final state save
    if (state) {
      saveBrowserImportState(state);
      onStateUpdate?.(state);
    }

    if (!dryRun && photosImported > 0 && !hooks.isCancelled?.()) {
      try {
        await client.call(com.atproto.repo.createRecord, {
          repo: client.assertDid!,
          collection: 'click.croft.toolkit.use',
          record: {
            $type: 'click.croft.toolkit.use',
            tool: {
              $type: 'click.croft.tools.jasper',
              recordsImported: photosImported,
            },
            createdAt: new Date().toISOString()
          }
        });
      } catch (err) {
        logger.warn(`Failed to log toolkit usage: ${(err as Error).message}`);
      }
    }

    return {
      success: photosImported,
      errors,
      photosImported,
      galleryItemsCreated,
      state,
      dailyLimitReached,
    };
  } catch (error) {
    logger.error(`Import failed: ${error}`);
    throw error;
  }
}
