/**
 * One post or story from the export to Spark, whole or not at all. The caller
 * says how to read and measure media, as the command line has no browser.
 */

import type { Client } from '@atproto/lex';
import type { ParsedMedia, ParsedPost, SparkAspectRatio } from "../core/types.js";
import { checkSparkShape, readSparkMedia } from "./spark-media.js";
import { publishSparkPost } from "./spark-publisher.js";
import { publishSparkStory, publishSparkVideoStory } from "./spark-story-publisher.js";
import { publishSparkVideoPost, uploadSparkVideo } from "./spark-video-publisher.js";

export interface SparkEntrySource {
  alt: string;
  load: (media: ParsedMedia) => Promise<Uint8Array>;
  measureImage: (data: Uint8Array) => Promise<SparkAspectRatio>;
  measureVideo: (data: Uint8Array) => Promise<SparkAspectRatio>;
}

export async function publishSparkEntry(
  client: Client,
  post: ParsedPost,
  { alt, load, measureImage, measureVideo }: SparkEntrySource,
): Promise<{ success: boolean; error?: string }> {
  const createdAt = post.createdAt.toISOString();
  try {
    checkSparkShape(post);
    // Everything is read and checked before anything is uploaded.
    const loaded: ParsedMedia[] = [];
    for (const item of post.media) {
      loaded.push({ ...item, data: new Blob([(await load(item)) as Uint8Array<ArrayBuffer>]) });
    }
    const media = await readSparkMedia({ ...post, media: loaded }, alt, measureImage);

    if (media.kind === "images") {
      return post.isStory
        ? await publishSparkStory(client, media.images, createdAt)
        : await publishSparkPost(client, media.images, createdAt, post.caption);
    }
    const data = new Uint8Array(await media.data.arrayBuffer());
    const aspectRatio = await measureVideo(data);
    const upload = await uploadSparkVideo(client, data, "video/mp4");
    if (!upload.success || !upload.blob) return { success: false, error: upload.error };
    return post.isStory
      ? await publishSparkVideoStory(client, upload.blob, alt, aspectRatio, createdAt)
      : await publishSparkVideoPost(client, upload.blob, alt, aspectRatio, createdAt, post.caption);
  } catch (error) {
    return { success: false, error: (error as Error).message };
  }
}
