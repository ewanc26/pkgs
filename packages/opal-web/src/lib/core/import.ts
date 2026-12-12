/**
 * Import orchestration logic — pure TypeScript, no Svelte deps.
 * Handles the conversion + publishing flow with progress + cancellation callbacks.
 */

import type { Client } from '@atproto/lex';
import type { Platform, MicroblogPost, ConvertResult, PublishProgress } from '@ewanc26/opal';
import { convertData, logToolkitUse, parseTwitterArchive, publishRecords } from '@ewanc26/opal';

export interface ImportResult {
  success: number;
  errors: number;
  cancelled: boolean;
}

export interface ImportCallbacks {
  onLog: (level: 'info' | 'success' | 'warn' | 'error' | 'progress', message: string) => void;
  onProgress: (p: PublishProgress) => void;
  isCancelled: () => boolean;
  /** Polled during a quota wait; true once ends it and retries. */
  retryNow: () => boolean;
  /** Posts an earlier run already published, so this run skips them. */
  alreadyPublished?: ReadonlyMap<string, { uri: string; cid: string }>;
  /** Called after each batch that publishes, so progress can be checkpointed. */
  onPublished?: (published: { originalId: string; uri: string; cid: string }[]) => void;
}

/**
 * Parse an export file for the given platform.
 * Long posts are automatically split into Bluesky threads.
 */
export async function parseExport(
  file: File,
  platform: Platform,
): Promise<ConvertResult> {
  const text = await file.text();
  const data = platform === 'twitter'
    ? parseTwitterArchive(text)
    : JSON.parse(text);

  return convertData(platform, data);
}

/**
 * Full import flow: parse → publish.
 */
export async function runImport(
  agent: Client,
  posts: MicroblogPost[],
  dryRun: boolean,
  { onLog, onProgress, isCancelled, retryNow, alreadyPublished, onPublished }: ImportCallbacks,
): Promise<ImportResult> {
  onLog('info', `Publishing ${posts.length.toLocaleString()} posts to ATProto…`);

  const res = await publishRecords(agent, posts, dryRun, {
    onProgress,
    onLog,
    isCancelled,
    retryNow,
    alreadyPublished,
    onPublished,
  });

  // Toolkit usage counts only the posts this run published, not resumed ones.
  const resumed = posts.filter((post) => alreadyPublished?.has(post.originalId)).length;
  const publishedNow = res.successCount - resumed;
  if (!dryRun && !res.cancelled && publishedNow > 0) {
    try {
      await logToolkitUse(agent, publishedNow);
    } catch (err) {
      onLog('warn', `Failed to log toolkit usage: ${(err as Error).message}`);
    }
  }

  return {
    success: res.successCount,
    errors: res.errorCount,
    cancelled: res.cancelled,
  };
}
