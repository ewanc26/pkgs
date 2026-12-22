#!/usr/bin/env node
/**
 * Jasper CLI: import an Instagram export to Grain, Spark or Bluesky. Flags, help,
 * prompts, sign-in and progress are the same as every croft.click CLI
 * (`@ewanc26/tui`); only the options differ.
 */
import { handleSelfUpdate } from "@ewanc26/self-update";
import { runAccountCommand, signIn } from "@ewanc26/tui/accounts";
import { CliUsageError, packageVersion, runCli, type CliValues } from "@ewanc26/tui/cli";
import { interruptHandler, reportProgress, trackCancellation } from "@ewanc26/tui/progress";
import { chooseOutcome, confirm, inputPath, isNonInteractive, select } from "@ewanc26/tui/prompt";
import { startTui } from "@ewanc26/tui/session";
import { reportCancelled, reportFailure, reportOutcome, reportResume } from "@ewanc26/tui/status";
import { restartArgv, selfCommand } from "./lib/restart.js";
import { countFlag, spec, targetFlag } from "./lib/cli.js";
import { TARGETS } from "./core/offerings.js";
import { log } from "./utils/logger.js";
import {
  isZipFile,
  parseExport,
  loadMediaFromPath,
  loadMediaFromZip,
} from "./lib/parser.js";
import { validateImage } from "./lib/image-utils.js";
import { oauth } from "./lib/auth.js";
import { getExistingPhotos } from "./lib/publisher.js";
import {
  blueskyDroppedMedia,
  getExistingBlueskyPosts,
  isBlueskyPostComplete,
  publishBlueskyPost,
  type BlueskyRecordRef,
} from "./lib/bluesky-publisher.js";
import {
  getExistingSparkPosts,
  publishSparkPost,
} from "./lib/spark-publisher.js";
import {
  publishSparkStory,
  getExistingSparkStories,
} from "./lib/spark-story-publisher.js";
import {
  uploadSparkVideo,
  publishSparkVideoPost,
} from "./lib/spark-video-publisher.js";
import {
  applyCaptionFixes,
  listSparkPosts,
  planCaptionFixes,
} from "./lib/caption-backfill.js";
import { RateLimitedPublisher } from "./lib/rate-limited-publisher.js";
import { config, DEFAULT_DAILY_LIMIT, TARGET_CONFIGS } from "./core/config.js";
import {
  galleryTitleForPost,
  galleryDescriptionForPost,
} from "./core/gallery.js";
import type {
  ImportState,
  ParsedPost,
  Target,
  SparkAspectRatio,
} from "./core/types.js";
import {
  saveImportState,
  loadImportState,
  listImportStates,
  clearAllImportStates,
  createImportState,
  verifyExportHash,
  isDailyLimitReached,
  updateForNewDay,
  getRemainingPosts,
  formatImportStateSummary,
  hashExportContents,
} from "./lib/import-state.js";
import path from "path";
import fs from "fs";
import { com } from '@bsky/sdk/lexicons'

/** What a person at the terminal is asked when jasper runs without arguments. */
async function runInteractive(): Promise<void> {
  const choice = await select("Jasper: what would you like to do?", [
    { value: "import", label: "Import an Instagram export" },
    { value: "fix-captions", label: "Add missing captions to Spark posts" },
    { value: "login", label: "Sign in" },
    { value: "accounts", label: "List signed-in accounts" },
    { value: "logout", label: "Sign out" },
  ]);
  if (choice === "fix-captions") {
    const input = await inputPath("Instagram export the posts came from, a ZIP or folder:", {
      validate: (answer) => (answer && fs.existsSync(path.resolve(answer)) ? null : "Enter a file or folder that exists"),
    });
    const outcome = await chooseOutcome("Spark", { file: false });
    await runFixCaptions({ input, dryRun: outcome === "preview", yes: false });
    return;
  }
  if (choice !== "import") {
    await runAccountCommand(oauth, spec.name, { [choice]: true });
    return;
  }

  const input = await inputPath("Instagram export, a ZIP or folder (you can drag it in):", {
    validate: (answer) => (answer && fs.existsSync(path.resolve(answer)) ? null : "Enter a file or folder that exists"),
  });
  const target = await select<Target>("Import to:", [...TARGETS]);
  const outcome = await chooseOutcome(TARGETS.find((t) => t.value === target)!.label, { file: false });
  await runImport({ input, target, dryRun: outcome === "preview", reverse: false, yes: false });
}

/**
 * Run import workflow
 */
async function runImport(options: {
  input: string;
  dryRun: boolean;
  limit?: number;
  reverse: boolean;
  yes: boolean;
  alt?: string;
  target: Target;
  handle?: string;
  dailyLimit?: number;
  resume?: boolean;
}): Promise<void> {
  const targetConfig = TARGET_CONFIGS[options.target];
  log.section(`Importing to ${TARGETS.find((t) => t.value === options.target)!.label}`);

  const dailyLimit = options.dailyLimit ?? DEFAULT_DAILY_LIMIT;

  // Validate input
  const absolutePath = path.resolve(options.input);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Nothing found at ${absolutePath}`);
  }

  // Check for existing import state
  let importState: ImportState | null = null;

  if (options.resume) {
    importState = await loadImportState(absolutePath);
    if (!importState) {
      throw new Error("No saved import for this export. Start one without --resume first.");
    }

    // Verify export hasn't changed
    log.progress("Verifying export file...");
    const hashValid = await verifyExportHash(importState);
    if (!hashValid) {
      throw new Error("The export has changed since this import started. Start a new import to begin again.");
    }
    log.success("Export verified");
    log.blank();

    log.info("Resuming previous import:");
    log.raw(formatImportStateSummary(importState));
    log.blank();
  } else {
    // Check for existing state (offer to resume)
    const existingState = await loadImportState(absolutePath);
    if (existingState && !options.yes && !isNonInteractive()) {
      log.info("Found previous import session:");
      log.raw(formatImportStateSummary(existingState));
      log.blank();
      const resumeChoice = await confirm("Resume this import?", true);
      if (resumeChoice) {
        importState = existingState;
        // Verify hash
        const hashValid = await verifyExportHash(importState);
        if (!hashValid) {
          log.warn("Export file has changed. Starting fresh.");
          importState = null;
        } else if (importState) {
          // Check if new day - reset daily counter
          if (new Date() >= new Date(importState.dailyResetAt)) {
            importState = updateForNewDay(importState);
          }
        }
      }
    }
  }

  // Parse export
  log.progress("Parsing Instagram export...");
  let posts = await parseExport(absolutePath);

  // Filter to image-only posts
  posts = posts.filter((p) => !p.skipped);

  // Sort by date (oldest first by default)
  if (options.reverse) {
    posts.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  } else {
    posts.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  // Apply limit
  if (options.limit && options.limit > 0) {
    posts = posts.slice(0, options.limit);
  }

  log.success(`Found ${posts.length} posts`);
  log.blank();

  // Filter out already imported posts if resuming
  if (importState) {
    const importedSet = new Set([
      ...importState.importedTimestamps,
      ...importState.skippedTimestamps,
    ]);
    posts = posts.filter((p) => !importedSet.has(p.createdAt.toISOString()));
    log.info(`${posts.length} posts remaining to import`);
    log.blank();
  }

  // Check daily limit
  if (importState && isDailyLimitReached(importState, dailyLimit)) {
    log.warn("Daily limit reached for this import session.");
    log.info(`Limit: ${dailyLimit} posts per day`);
    log.info(`Imported today: ${importState.dailyImported}`);
    log.info(
      `Resets at: ${new Date(importState.dailyResetAt).toLocaleString()}`,
    );
    log.blank();
    log.info("Run `jasper --resume` tomorrow to continue.");
    return;
  }

  // Calculate how many we can import today
  const alreadyImportedToday = importState?.dailyImported ?? 0;
  const canImportToday = dailyLimit - alreadyImportedToday;
  const postsToImport = Math.min(posts.length, canImportToday);

  // Preview
  if (posts.length > 0) {
    log.info(
      `Posts range from ${posts[0].createdAt.toLocaleDateString()} to ${posts[posts.length - 1].createdAt.toLocaleDateString()}`,
    );
    log.blank();

    if (posts.length > canImportToday) {
      log.info(`Daily limit: ${canImportToday} posts today`);
      log.info(
        `Total remaining: ${posts.length} posts (${Math.ceil(posts.length / dailyLimit)} days)`,
      );
      log.blank();
    }

    if (!options.yes) {
      const proceed = await confirm(`Import ${postsToImport} posts?`, false, "--yes");
      if (!proceed) {
        log.info("Cancelled");
        return;
      }
    }
  }

  if (options.dryRun) {
    log.blank();
    log.info("Dry run: no posts will be created");
    log.blank();

    // Show first few posts
    const preview = posts.slice(0, 5);
    for (const post of preview) {
      const dropped =
        options.target === "bluesky" && !post.isStory ? blueskyDroppedMedia(post.media) : [];
      log.raw(
        `  ${post.createdAt.toLocaleDateString()}: ${post.caption?.substring(0, 50) || "(no caption)"}${post.media.length > 1 ? ` (${post.media.length} photos)` : ""}${dropped.length > 0 ? ` [${dropped.join("; ")}]` : ""}`,
      );
    }
    if (posts.length > 5) {
      log.raw(`  ... and ${posts.length - 5} more`);
    }
    return;
  }

  const account = await signIn(oauth, spec.name, options.handle);
  let agent = account.client;

  // Get existing posts for deduplication
  const existingLabel = { grain: "photos", spark: "Spark posts", bluesky: "Bluesky posts" }[options.target];
  const existingCountLabel = { grain: "photos", spark: "posts", bluesky: "posts" }[options.target];
  log.progress(`Checking for existing ${existingLabel}...`);
  const existingBluesky =
    options.target === "bluesky"
      ? await getExistingBlueskyPosts(agent)
      : new Map<string, BlueskyRecordRef[]>();
  const existing =
    options.target === "spark"
      ? await getExistingSparkPosts(agent)
      : options.target === "bluesky"
        ? new Set(existingBluesky.keys())
        : await getExistingPhotos(agent);
  const existingStories =
    options.target === "spark"
      ? await getExistingSparkStories(agent)
      : new Set<string>();
  log.success(
    `Found ${existing.size} existing ${existingCountLabel}${existingStories.size > 0 ? `, ${existingStories.size} stories` : ""}`,
  );
  log.blank();

  // If the terminal restarts mid-import, this brings the same import back.
  if (!options.dryRun) {
    reportResume(restartArgv(process.argv.slice(2), selfCommand(process.argv[1], process.execPath)));
  }

  // Create rate-limited publisher
  const cancellation = trackCancellation();
  const progress = reportProgress("Importing", cancellation.isCancelled);
  const publisher = new RateLimitedPublisher(agent, options.dryRun, undefined, cancellation.isCancelled);
  // Spark posts are written straight through the client, so it waits too.
  agent = publisher.getClient();

  // Create import state if new
  if (!importState) {
    const exportHash = await hashExportContents(absolutePath);
    importState = createImportState(
      absolutePath,
      exportHash,
      options.target,
      "",
      "",
      posts.length,
      dailyLimit,
    );
    await saveImportState(importState);
  }

  // Alt text handling
  const getAltText = (post: { caption?: string }): string => {
    if (options.alt) return options.alt;
    return post.caption || "";
  };

  // Import posts
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  const isZip = isZipFile(absolutePath);

  // Track progress for state updates
  const trackProgress = async (
    post: ParsedPost,
    status: "imported" | "skipped" | "failed",
  ) => {
    if (!importState) return;
    // Stopping mid-request is not a failure: leave the post for the resume.
    if (status === "failed" && cancellation.isCancelled()) return;

    const timestamp = post.createdAt.toISOString();
    if (status === "imported") {
      importState.importedTimestamps.push(timestamp);
      importState.dailyImported++;
      importState.lastImportAt = new Date().toISOString();
    } else if (status === "skipped") {
      importState.skippedTimestamps.push(timestamp);
    } else {
      importState.failedTimestamps.push(timestamp);
    }

    // Save after every post, so a crash cannot lose imported posts from the checkpoint.
    await saveImportState(importState);
  };

  // Ctrl+C finishes the current post and saves.
  try {
  for (let i = 0; i < postsToImport; i++) {
    if (cancellation.isCancelled()) break;
    progress.update(i, postsToImport);
    const post = posts[i];
    const timestamp = post.createdAt.toISOString();

    // Skip if already exists. A Bluesky thread counts only once all its parts are there.
    const alreadyDone =
      options.target === "bluesky"
        ? isBlueskyPostComplete(existingBluesky.get(timestamp), post.media)
        : existing.has(timestamp);
    if (alreadyDone) {
      skipped++;
      await trackProgress(post, "skipped");
      log.debug(`Skipping duplicate: ${timestamp}`);
      continue;
    }

    log.debug(`[${i + 1}/${postsToImport}] ${post.createdAt.toLocaleDateString()}`);

    if (options.target === "spark") {
      // Spark: handle stories, videos, and image posts
      const isStory = post.isStory ?? false;
      const dedupSet = isStory ? existingStories : existing;

      // Check dedup for this specific type
      if (dedupSet.has(timestamp)) {
        skipped++;
        await trackProgress(post, "skipped");
        log.debug(
          `Skipping duplicate ${isStory ? "story" : "post"}: ${timestamp}`,
        );
        continue;
      }

      // Separate media into images and videos
      const imageItems: Array<{
        data: Uint8Array;
        mimeType: string;
        size: number;
        alt: string;
        aspectRatio?: SparkAspectRatio;
      }> = [];

      let videoMedia: { path: string; originalUri: string } | null = null;

      for (const media of post.media) {
        if (media.type === "video") {
          // Use the first video as the primary media
          if (!videoMedia) {
            videoMedia = { path: media.path, originalUri: media.originalUri };
          }
          continue;
        }

        try {
          const imageData = isZip
            ? await loadMediaFromZip(absolutePath, media.originalUri)
            : await loadMediaFromPath(media.path);

          const validation = await validateImage(imageData);
          if (!validation.valid) {
            log.warn(`Invalid image: ${validation.error}`);
            continue;
          }

          const imageUtils = await import("./lib/image-utils.js");
          const dims = await imageUtils.getImageDimensions(imageData);
          const aspectRatio = imageUtils.calculateAspectRatio(
            dims.width,
            dims.height,
          );

          imageItems.push({
            data: imageData,
            mimeType: await imageUtils.getMimeType(imageData),
            size: imageData.length,
            alt: getAltText(post),
            aspectRatio,
          });
        } catch (error) {
          log.warn(`Error loading image: ${(error as Error).message}`);
        }
      }

      // Video post: upload video and create post with so.sprk.media.video
      if (videoMedia) {
        try {
          const videoData = isZip
            ? await loadMediaFromZip(absolutePath, videoMedia.originalUri)
            : await loadMediaFromPath(videoMedia.path);

          const uploadResult = await uploadSparkVideo(
            agent,
            new Uint8Array(videoData),
            "video/mp4",
          );

          if (!uploadResult.success || !uploadResult.blob) {
            failed++;
            await trackProgress(post, "failed");
            log.warn(`Failed to upload video: ${uploadResult.error}`);
            continue;
          }

          // Get video dimensions for aspect ratio
          const imageUtils = await import("./lib/image-utils.js");
          const dims = await imageUtils.getVideoDimensions(videoData);
          const aspectRatio = imageUtils.calculateAspectRatio(
            dims.width,
            dims.height,
          );

          if (isStory) {
            // Story with video
            const { publishSparkVideoStory } =
              await import("./lib/spark-story-publisher.js");
            const result = await publishSparkVideoStory(
              agent,
              uploadResult.blob,
              getAltText(post),
              aspectRatio,
              timestamp,
              options.dryRun,
            );

            if (result.success) {
              imported++;
              await trackProgress(post, "imported");
            } else {
              failed++;
              await trackProgress(post, "failed");
              log.warn(`Failed to publish video story: ${result.error}`);
            }
          } else {
            // Regular post with video
            const result = await publishSparkVideoPost(
              agent,
              uploadResult.blob,
              getAltText(post),
              aspectRatio,
              timestamp,
              post.caption,
              options.dryRun,
            );

            if (result.success) {
              imported++;
              await trackProgress(post, "imported");
            } else {
              failed++;
              await trackProgress(post, "failed");
              log.warn(`Failed to publish video post: ${result.error}`);
            }
          }
        } catch (error) {
          failed++;
          await trackProgress(post, "failed");
          log.error(`Error processing video: ${(error as Error).message}`);
        }
      } else if (imageItems.length > 0) {
        // Image-only post/story
        const imagesToPublish = imageItems.slice(
          0,
          targetConfig.maxImagesPerPost,
        );

        try {
          if (isStory) {
            const result = await publishSparkStory(
              agent,
              imagesToPublish,
              timestamp,
              options.dryRun,
            );

            if (result.success) {
              imported++;
              await trackProgress(post, "imported");
            } else {
              failed++;
              await trackProgress(post, "failed");
              log.warn(`Failed to publish story: ${result.error}`);
            }
          } else {
            const result = await publishSparkPost(
              agent,
              imagesToPublish,
              timestamp,
              post.caption,
              options.dryRun,
            );

            if (result.success) {
              imported++;
              await trackProgress(post, "imported");
            } else {
              failed++;
              await trackProgress(post, "failed");
              log.warn(`Failed to publish: ${result.error}`);
            }
          }
        } catch (error) {
          failed++;
          await trackProgress(post, "failed");
          log.error(
            `Error publishing Spark ${isStory ? "story" : "post"}: ${(error as Error).message}`,
          );
        }
      } else {
        // No usable media
        failed++;
        await trackProgress(post, "failed");
      }
    } else if (options.target === "bluesky") {
      // Bluesky: one post per Instagram post, split into a thread past four images. Stories and
      // videos have no Bluesky equivalent here, so they are skipped.
      if (post.isStory) {
        skipped++;
        await trackProgress(post, "skipped");
        log.debug(`Skipping story (Bluesky does not support stories): ${timestamp}`);
        continue;
      }

      for (const note of blueskyDroppedMedia(post.media)) {
        log.warn(`${timestamp}: ${note}`);
      }
      const imageItems: Array<{ data: Uint8Array; alt: string }> = [];
      const hasVideo = post.media.some((media) => media.type === "video");
      for (const media of post.media) {
        if (media.type === "video") continue;

        try {
          const imageData = isZip
            ? await loadMediaFromZip(absolutePath, media.originalUri)
            : await loadMediaFromPath(media.path);

          const validation = await validateImage(imageData);
          if (!validation.valid) {
            log.warn(`Invalid image: ${validation.error}`);
            continue;
          }

          imageItems.push({ data: imageData, alt: getAltText(post) });
        } catch (error) {
          log.warn(`Error loading image: ${(error as Error).message}`);
        }
      }

      if (imageItems.length === 0) {
        if (hasVideo) {
          skipped++;
          await trackProgress(post, "skipped");
          log.debug(`Skipping video post (Bluesky does not support videos): ${timestamp}`);
        } else {
          failed++;
          await trackProgress(post, "failed");
        }
        continue;
      }

      try {
        const result = await publishBlueskyPost(
          agent,
          imageItems,
          timestamp,
          post.caption,
          options.dryRun,
          existingBluesky.get(timestamp) ?? [],
        );

        if (result.success) {
          imported++;
          await trackProgress(post, "imported");
        } else {
          failed++;
          await trackProgress(post, "failed");
          log.warn(`Failed to publish: ${result.error}`);
        }
      } catch (error) {
        failed++;
        await trackProgress(post, "failed");
        log.error(`Error publishing Bluesky post: ${(error as Error).message}`);
      }
    } else {
      // Grain: one photo per record, gallery items
      // Skip stories (Grain doesn't support them)
      if (post.isStory) {
        skipped++;
        await trackProgress(post, "skipped");
        log.debug(
          `Skipping story (Grain does not support stories): ${timestamp}`,
        );
        continue;
      }
      const photoUris: string[] = [];
      for (const media of post.media) {
        if (media.type === "video") {
          skipped++;
          await trackProgress(post, "skipped");
          continue;
        }

        try {
          // Load image
          const imageData = isZip
            ? await loadMediaFromZip(absolutePath, media.originalUri)
            : await loadMediaFromPath(media.path);

          // Validate
          const validation = await validateImage(imageData);
          if (!validation.valid) {
            failed++;
            await trackProgress(post, "failed");
            log.warn(`Invalid image: ${validation.error}`);
            continue;
          }

          // Publish photo
          const imageUtils = await import("./lib/image-utils.js");
          const dims = await imageUtils.getImageDimensions(imageData);
          const aspectRatio = imageUtils.calculateAspectRatio(
            dims.width,
            dims.height,
          );

          const altText = getAltText(post) || undefined;
          const result = await publisher.publishPhoto(
            imageData,
            aspectRatio,
            timestamp,
            altText,
          );

          if (result.success) {
            imported++;
            await trackProgress(post, "imported");
            if (result.uri) {
              photoUris.push(result.uri);
            }
          } else {
            failed++;
            await trackProgress(post, "failed");
            log.warn(`Failed to publish: ${result.error}`);
          }
        } catch (error) {
          failed++;
          await trackProgress(post, "failed");
          log.error(`Error processing media: ${(error as Error).message}`);
        }
      }

      // A gallery is one post in Grain, so each imported post becomes its own
      // gallery holding that post's photos, with the post's own caption and
      // timestamp. Posts whose photos all failed are left out.
      if (photoUris.length > 0) {
        const title = galleryTitleForPost(post.caption, post.createdAt);
        const description = galleryDescriptionForPost(post.caption);
        const gallery = await publisher.createGallery(
          title,
          description,
          timestamp,
        );
        if (gallery.success && gallery.uri) {
          for (let position = 0; position < photoUris.length; position++) {
            const itemResult = await publisher.createGalleryItem(
              gallery.uri,
              photoUris[position],
              position,
              timestamp,
            );
            if (!itemResult.success) {
              log.warn(`Failed to add photo to gallery: ${itemResult.error}`);
            }
          }
        } else {
          log.warn(`Failed to create gallery: ${gallery.error}`);
        }
      }
    }

    // Rate limit delay
    if (i < postsToImport - 1) {
      await new Promise((resolve) =>
        setTimeout(resolve, config.DEFAULT_UPLOAD_DELAY),
      );
    }
  }

  } finally {
    progress.finish();
    cancellation.dispose();
  }
  const stopped = cancellation.isCancelled();

  // Final state save
  if (importState) {
    await saveImportState(importState);
  }

  // Summary
  log.blank();
  log.section(stopped ? "Import stopped" : "Import complete");
  if (stopped) log.info("Progress saved. Run `jasper --resume` to continue.");
  log.info(`Total: ${postsToImport}`);
  log.success(`Imported: ${imported}`);
  if (skipped > 0) log.info(`Skipped (duplicates/videos): ${skipped}`);
  if (failed > 0) log.error(`Failed: ${failed}`);
  if (stopped) reportCancelled(`Stopped after ${imported} post(s)`);
  else if (failed > 0) reportFailure(`${failed} post(s) failed`);
  else reportOutcome(options.dryRun ? `Preview: ${postsToImport} post(s)` : `Imported ${imported} post(s)`);

  if (!options.dryRun && imported > 0 && !stopped) {
    try {
      await agent.call(com.atproto.repo.createRecord, {
        repo: agent.assertDid!,
        collection: 'click.croft.toolkit.use',
        record: {
          $type: 'click.croft.toolkit.use',
          tool: {
            $type: 'click.croft.tools.jasper',
            recordsImported: imported,
          },
          createdAt: new Date().toISOString()
        }
      });
    } catch (err) {
      log.warn(`Failed to log toolkit usage: ${(err as Error).message}`);
    }
  }

  // Show remaining if daily limit was hit
  if (importState) {
    const remaining = getRemainingPosts(importState);
    if (remaining > 0) {
      log.blank();
      log.info(`Remaining: ${remaining} posts`);
      log.info(`Run \`jasper --resume\` tomorrow to continue.`);
    }
  }
}

/**
 * Add captions to Spark posts published without one (Jasper 0.9.5 and
 * earlier dropped single-photo captions), taking them from the export.
 */
async function runFixCaptions(options: {
  input: string;
  dryRun: boolean;
  yes: boolean;
  handle?: string;
}): Promise<void> {
  log.section("Adding missing captions to Spark posts");
  const posts = await parseExport(path.resolve(options.input));
  const account = await signIn(oauth, spec.name, options.handle);

  log.progress("Reading your Spark posts...");
  const published = await listSparkPosts(account.client);
  const fixes = planCaptionFixes(published, posts);
  log.success(`${fixes.length} of ${published.length} Spark post(s) are missing a caption the export has`);
  if (fixes.length === 0) return reportOutcome("No captions to add");

  for (const fix of fixes.slice(0, 10)) {
    const text = String((fix.value.caption as { text: string }).text);
    log.raw(`  ${fix.createdAt}: ${text.replace(/\s+/g, " ").substring(0, 50)}`);
  }
  if (fixes.length > 10) log.raw(`  ...and ${fixes.length - 10} more`);
  log.blank();

  if (options.dryRun) return reportOutcome(`Preview: ${fixes.length} caption(s) to add`);
  if (!options.yes && !(await confirm(`Add ${fixes.length} caption(s)?`, false, "--yes"))) {
    return reportCancelled("No captions added");
  }

  const publisher = new RateLimitedPublisher(account.client);
  const done = await applyCaptionFixes(publisher.getClient(), fixes, (n) =>
    log.progress(`Updated ${n}/${fixes.length}`),
  );
  reportOutcome(`Added ${done} caption(s)`);
}

async function main({ values }: { values: CliValues }): Promise<void> {
  if (await runAccountCommand(oauth, spec.name, values)) return;

  if (values["list-imports"]) {
    const states = await listImportStates();
    if (states.length === 0) return log.info("No pending imports");
    log.section("Pending imports");
    for (const state of states) {
      log.raw(formatImportStateSummary(state));
      log.blank();
    }
    return;
  }

  if (values["clear-imports"]) {
    const cleared = await clearAllImportStates();
    return log.info(cleared === 0 ? "No pending imports to clear" : `Cleared ${cleared} pending import(s)`);
  }

  await startTui({ onInterrupt: interruptHandler });
  const input = typeof values.input === "string" ? values.input : undefined;
  const common = {
    target: targetFlag(values),
    handle: typeof values.handle === "string" ? values.handle : undefined,
    dailyLimit: countFlag(values, "daily-limit"),
    dryRun: values["dry-run"] === true,
    reverse: values.reverse === true,
    yes: values.yes === true,
    limit: countFlag(values, "limit"),
    alt: typeof values.alt === "string" ? values.alt : undefined,
  };

  if (values["fix-captions"]) {
    if (!input) throw new CliUsageError("--fix-captions needs the export the posts came from: -i <export>.");
    return runFixCaptions({ input, dryRun: common.dryRun, yes: common.yes, handle: common.handle });
  }

  if (values.resume && !input) {
    const states = await listImportStates();
    if (states.length === 0) throw new Error("No pending imports to resume. Start one with: jasper -i <export>");
    let state = states[0]!;
    if (states.length > 1) {
      const session = countFlag(values, "session");
      if (session !== undefined) {
        if (session > states.length) {
          throw new CliUsageError(`--session ${session}: there are ${states.length} pending imports (see --list-imports).`);
        }
        state = states[session - 1]!;
      } else {
        state = await select(
          "Which import should carry on?",
          states.map((s) => ({ value: s, label: path.basename(s.exportPath), hint: `${getRemainingPosts(s)} remaining` })),
          { flag: "--session <n>" },
        );
      }
    }
    return runImport({ ...common, input: state.exportPath, target: state.target ?? common.target, resume: true, dryRun: false, yes: false });
  }

  if (input) return runImport({ ...common, input, resume: values.resume === true });

  if (isNonInteractive()) throw new CliUsageError("Nothing to do: pass -i <export>, --resume, or --login.");
  await runInteractive();
}

export function runCLI(argv: string[] = process.argv.slice(2)): Promise<void> {
  return runCli({ ...spec, version: packageVersion(import.meta.url) }, main, argv);
}

const updateExit = await handleSelfUpdate({ packageName: "@ewanc26/jasper", from: import.meta.url });
if (updateExit !== null) process.exit(updateExit);
await runCLI();
