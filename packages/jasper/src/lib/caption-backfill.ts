/**
 * Add missing captions to Spark posts Jasper already published.
 *
 * Jasper 0.9.5 and earlier read only a post's top-level `title`, so
 * single-photo posts (whose caption Instagram keeps in `media[0].title`)
 * were published without one. This pairs each published post with its
 * export post by `createdAt` and updates only those that lack a caption
 * the export has.
 */
import type { Client } from "@atproto/lex";
import { com } from "@bsky/sdk/lexicons";
import type { ParsedPost } from "../core/types.js";
import { buildSparkCaption } from "./spark-caption.js";
import { SPARK_POST_COLLECTION } from "../core/config.js";

/** Most writes com.atproto.repo.applyWrites takes at once. */
const APPLY_WRITES_MAX = 200;

export interface PublishedSparkPost {
  uri: string;
  value: Record<string, unknown>;
}

export interface CaptionFix {
  rkey: string;
  createdAt: string;
  value: Record<string, unknown>;
}

/** The record key at the end of an at:// URI. */
function rkeyOf(uri: string): string {
  return uri.slice(uri.lastIndexOf("/") + 1);
}

/**
 * Plan the updates: published posts with no caption whose export post
 * (same createdAt, not a story) has one. Each fix is the whole record with
 * the caption added.
 */
export function planCaptionFixes(
  published: PublishedSparkPost[],
  posts: ParsedPost[],
): CaptionFix[] {
  const captions = new Map<string, string>();
  for (const post of posts) {
    if (post.isStory || !post.caption) continue;
    captions.set(post.createdAt.toISOString(), post.caption);
  }

  const fixes: CaptionFix[] = [];
  for (const record of published) {
    const createdAt = record.value.createdAt;
    if (typeof createdAt !== "string" || record.value.caption) continue;
    const caption = buildSparkCaption(captions.get(createdAt));
    if (!caption) continue;
    fixes.push({
      rkey: rkeyOf(record.uri),
      createdAt,
      value: { ...record.value, caption },
    });
  }
  return fixes;
}

/** Every so.sprk.feed.post in the signed-in account. */
export async function listSparkPosts(client: Client): Promise<PublishedSparkPost[]> {
  const records: PublishedSparkPost[] = [];
  let cursor: string | undefined;
  do {
    const result = await client.call(com.atproto.repo.listRecords, {
      repo: client.assertDid!,
      collection: SPARK_POST_COLLECTION,
      limit: 100,
      cursor,
    });
    for (const record of result.records) {
      records.push({ uri: record.uri, value: record.value as Record<string, unknown> });
    }
    cursor = result.cursor;
  } while (cursor);
  return records;
}

/** Write the fixes in applyWrites batches; returns how many were updated. */
export async function applyCaptionFixes(
  client: Client,
  fixes: CaptionFix[],
  onBatch: (done: number) => void = () => {},
): Promise<number> {
  let done = 0;
  for (let start = 0; start < fixes.length; start += APPLY_WRITES_MAX) {
    const chunk = fixes.slice(start, start + APPLY_WRITES_MAX);
    await client.call(com.atproto.repo.applyWrites, {
      repo: client.assertDid!,
      writes: chunk.map((fix) => ({
        $type: "com.atproto.repo.applyWrites#update",
        collection: SPARK_POST_COLLECTION,
        rkey: fix.rkey,
        value: fix.value,
      })) as any,
    });
    done += chunk.length;
    onBatch(done);
  }
  return done;
}
