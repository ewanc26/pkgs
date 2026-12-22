/**
 * Publisher for Bluesky photo posts. Handles blob upload and
 * app.bsky.feed.post records with an app.bsky.embed.images embed.
 *
 * A Bluesky post holds at most four images, each blob at most 2 MB (the current app.bsky.embed.images limit). Captions
 * follow the same 300-grapheme / 3000-byte limit as Spark, so the caption
 * truncation is shared.
 */
import { uploadBlob } from "./pds.js";
import type { Client } from "@atproto/lex";
import { generateTID } from "@ewanc26/tid";
import { detectFacets, truncateCaption, type SparkFacet } from "./spark-caption.js";
import {
  BLUESKY_EMBED_IMAGES,
  BLUESKY_POST_COLLECTION,
  TARGET_CONFIGS,
} from "../core/config.js";
import { log } from "../utils/logger.js";
import { com } from "@bsky/sdk/lexicons";

const MAX_IMAGES = TARGET_CONFIGS.bluesky.maxImagesPerPost;
const MAX_IMAGE_BYTES = TARGET_CONFIGS.bluesky.maxImageSize;

/** An image to attach to a Bluesky post. */
export interface BlueskyImageInput {
  data: Uint8Array;
  alt?: string;
}

/** A blob already uploaded for a Bluesky post. */
export interface BlueskyUploadedImage {
  blob: { cid: string; mimeType: string; size: number };
  alt?: string;
  aspectRatio?: { width: number; height: number };
}

export interface BlueskyPublishResult {
  success: boolean;
  uri?: string;
  cid?: string;
  error?: string;
}

interface BlueskyFacet {
  index: { byteStart: number; byteEnd: number };
  features: Array<Record<string, unknown>>;
}

/**
 * Describe the media a Bluesky import will not carry. Images are never dropped:
 * a post with more than four is split into a thread. Videos are skipped.
 */
export function blueskyDroppedMedia(media: ReadonlyArray<{ type: string }>): string[] {
  const videos = media.filter((m) => m.type === "video").length;
  const notes: string[] = [];
  if (videos > 0) {
    notes.push(`${videos} video${videos > 1 ? "s" : ""} not imported (Bluesky does not support videos)`);
  }
  return notes;
}

/** Split an Instagram post's images into thread parts of at most four. */
export function chunkForBluesky<T>(images: T[]): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < images.length; i += MAX_IMAGES) {
    parts.push(images.slice(i, i + MAX_IMAGES));
  }
  return parts;
}

/**
 * Turn a caption into Bluesky post text and facets. The text is truncated
 * first, so the facet byte offsets are computed against what is published.
 */
export function buildBlueskyText(caption?: string): { text: string; facets?: BlueskyFacet[] } {
  const trimmed = caption?.trim();
  if (!trimmed) return { text: "" };

  const text = truncateCaption(trimmed);
  const facets = detectFacets(text).map((facet: SparkFacet) => ({
    index: facet.index,
    // Same feature shapes as Spark's, under Bluesky's richtext namespace.
    features: facet.features.map((feature) => ({
      ...feature,
      $type: feature.$type.replace("so.sprk.richtext.facet", "app.bsky.richtext.facet"),
    })),
  }));
  return facets.length > 0 ? { text, facets } : { text };
}

/** A strong reference to a record: its AT-URI and CID. */
export interface BlueskyStrongRef {
  uri: string;
  cid: string;
}

/**
 * Build the app.bsky.feed.post record for one thread part. The caller gives at
 * most four images per part. `reply` is set on every part after the first.
 */
export function buildBlueskyPostRecord(input: {
  createdAt: string;
  caption?: string;
  images: BlueskyUploadedImage[];
  reply?: { root: BlueskyStrongRef; parent: BlueskyStrongRef };
}): Record<string, unknown> {
  const { text, facets } = buildBlueskyText(input.caption);

  const images = input.images.map((img) => ({
    image: {
      $type: "blob",
      ref: { $link: img.blob.cid },
      mimeType: img.blob.mimeType,
      size: img.blob.size,
    },
    alt: img.alt ?? "",
    ...(img.aspectRatio ? { aspectRatio: img.aspectRatio } : {}),
  }));

  const record: Record<string, unknown> = {
    $type: BLUESKY_POST_COLLECTION,
    text,
    createdAt: input.createdAt,
    embed: { $type: BLUESKY_EMBED_IMAGES, images },
  };
  if (facets) record.facets = facets;
  if (input.reply) record.reply = input.reply;
  return record;
}

/** A record already on the account, with the reply references that place it in a thread. */
export interface BlueskyRecordRef extends BlueskyStrongRef {
  reply?: { root: BlueskyStrongRef; parent: BlueskyStrongRef };
}

/**
 * Order one Instagram post's records (all sharing its createdAt) into thread
 * order: the root, then each reply to the one before. Returns [] when no root
 * is found.
 */
export function orderBlueskyThread(records: BlueskyRecordRef[]): BlueskyRecordRef[] {
  const root = records.find((r) => !r.reply);
  if (!root) return [];
  const replyByParent = new Map<string, BlueskyRecordRef>();
  for (const r of records) {
    if (r.reply) replyByParent.set(r.reply.parent.uri, r);
  }
  const chain = [root];
  let next = replyByParent.get(root.uri);
  while (next && chain.length <= records.length) {
    chain.push(next);
    next = replyByParent.get(next.uri);
  }
  return chain;
}

/** How many thread parts an Instagram post needs: one per four photos, at least one. */
export function blueskyPartCount(media: ReadonlyArray<{ type: string }>): number {
  const images = media.filter((m) => m.type !== "video").length;
  return Math.max(1, Math.ceil(images / MAX_IMAGES));
}

/** Whether a post's records already hold every part it needs. */
export function isBlueskyPostComplete(
  records: BlueskyRecordRef[] | undefined,
  media: ReadonlyArray<{ type: string }>,
): boolean {
  return !!records && orderBlueskyThread(records).length >= blueskyPartCount(media);
}

/**
 * Publish one Instagram post to Bluesky. Up to four images go in the first
 * post. Any further images become replies, four per post, in a thread. The
 * caption sits on the first post. All parts share the original createdAt, so
 * the timestamp dedupe still matches the whole thread.
 *
 * `existing` holds the records already on the account for this createdAt. The
 * parts they cover are not written again, and the missing parts are added as
 * replies to the existing root and last part. A thread that is already
 * complete is left alone.
 *
 * Images are resized to the 2 MB blob limit where the Node image helpers can
 * do it. The browser helper does not resize yet, so an oversized image there
 * fails with a clear error instead of being rejected by the PDS.
 *
 * If a part fails, the parts before it stay published and the result is an
 * error that names the root post. A rerun resumes from the first missing part.
 */
export async function publishBlueskyPost(
  client: Client,
  images: BlueskyImageInput[],
  createdAt: string,
  caption?: string,
  dryRun = false,
  existing: BlueskyRecordRef[] = [],
): Promise<BlueskyPublishResult> {
  if (dryRun) {
    return { success: true, uri: "dry-run", cid: "dry-run" };
  }

  if (images.length === 0) {
    return { success: false, error: "No images to publish" };
  }

  const parts = chunkForBluesky(images);
  const chain = orderBlueskyThread(existing);
  if (chain.length >= parts.length) {
    return { success: true, uri: chain[0].uri, cid: chain[0].cid };
  }

  const isBrowser = typeof globalThis !== "undefined" && "window" in globalThis;
  // Reply references hold only a strong ref: the uri and cid, not the record.
  const strongRef = (r: BlueskyRecordRef): BlueskyStrongRef => ({ uri: r.uri, cid: r.cid });
  let root: BlueskyStrongRef | undefined = chain[0] && strongRef(chain[0]);
  let parent: BlueskyStrongRef | undefined = chain[chain.length - 1] && strongRef(chain[chain.length - 1]);

  for (let index = chain.length; index < parts.length; index++) {
    const partNumber = `${index + 1} of ${parts.length}`;
    try {
      const uploaded: BlueskyUploadedImage[] = [];
      for (const img of parts[index]) {
        const processed = isBrowser
          ? await (await import("./browser-image-utils.js")).processImageBrowser(img.data)
          : await (await import("./image-utils.js")).processImage(img.data, MAX_IMAGE_BYTES);

        if (processed.size > MAX_IMAGE_BYTES) {
          throw new Error(`Image is ${processed.size} bytes, over Bluesky's ${MAX_IMAGE_BYTES} byte limit`);
        }

        const blob = await uploadBlob(client, processed.processed, processed.mimeType);
        uploaded.push({ blob, alt: img.alt || undefined, aspectRatio: processed.aspectRatio });
      }

      const response: { uri: string; cid: string } = await client.call(com.atproto.repo.createRecord, {
        repo: client.assertDid,
        collection: BLUESKY_POST_COLLECTION,
        // A fresh TID per part: generateTID advances a monotonic clock, so
        // the parts that share one createdAt still get distinct rkeys.
        rkey: generateTID(createdAt),
        record: buildBlueskyPostRecord({
          createdAt,
          caption: index === 0 ? caption : undefined,
          images: uploaded,
          reply: root && parent ? { root, parent } : undefined,
        }) as any,
      });

      const ref: BlueskyStrongRef = { uri: response.uri, cid: response.cid };
      root ??= ref;
      parent = ref;
    } catch (error) {
      const message = (error as Error).message;
      if (!root) {
        return { success: false, error: message };
      }
      return {
        success: false,
        uri: root.uri,
        cid: root.cid,
        error: `thread incomplete: part ${partNumber} failed (${message}); earlier parts stay published`,
      };
    }
  }

  return { success: true, uri: root!.uri, cid: root!.cid };
}

/**
 * Read every app.bsky.feed.post on the account, grouped by createdAt. Each
 * group holds the records of one Instagram post, which may be a thread.
 */
export async function getExistingBlueskyPosts(client: Client): Promise<Map<string, BlueskyRecordRef[]>> {
  const existing = new Map<string, BlueskyRecordRef[]>();

  try {
    let cursor: string | undefined;
    do {
      const result = await client.call(com.atproto.repo.listRecords, {
        repo: client.assertDid,
        collection: BLUESKY_POST_COLLECTION,
        limit: 100,
        cursor,
      });

      for (const record of result.records) {
        const value = record.value as {
          createdAt?: string;
          reply?: { root: { uri: string; cid: string }; parent: { uri: string; cid: string } };
        };
        if (!value.createdAt) continue;
        const ref: BlueskyRecordRef = {
          uri: record.uri,
          cid: record.cid,
          reply: value.reply
            ? { root: { ...value.reply.root }, parent: { ...value.reply.parent } }
            : undefined,
        };
        const group = existing.get(value.createdAt) ?? [];
        group.push(ref);
        existing.set(value.createdAt, group);
      }

      cursor = result.cursor;
    } while (cursor);
  } catch (error) {
    log.warn(
      "Could not fetch existing Bluesky posts (continuing without deduplication)",
    );
  }

  return existing;
}
