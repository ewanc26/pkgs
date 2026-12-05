/**
 * Environment-agnostic helpers for reading Instagram export JSON.
 * Shared by the Node parser (parser.ts) and the browser pipeline (browser.ts).
 */
import type {
  InstagramExportMedia,
  InstagramExportPost,
} from "../core/types.js";

/**
 * Keys Instagram wraps media lists in, depending on the file and export year:
 * `stories.json` → `ig_stories`, `archived_posts.json` → `ig_archived_post_media`.
 */
const WRAPPER_KEYS = ["ig_stories", "ig_archived_post_media", "ig_posts"];

/**
 * Normalise the parsed contents of posts_1.json / stories(.json|_1.json)
 * into a list of posts with a `media` array.
 *
 * Handles:
 * - a bare array of posts (posts_1.json)
 * - a single post object (one-post exports)
 * - an object wrapping the list (`{"ig_stories": [...]}`)
 * - flat media entries without a `media` array (each story is one media item)
 */
export function normalizeExportPosts(data: unknown): InstagramExportPost[] {
  let list: unknown[];

  if (Array.isArray(data)) {
    list = data;
  } else if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    const key = WRAPPER_KEYS.find((k) => Array.isArray(obj[k]));
    list = key ? (obj[key] as unknown[]) : [obj];
  } else {
    return [];
  }

  const posts: InstagramExportPost[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;

    if (Array.isArray(raw.media)) {
      posts.push(raw as unknown as InstagramExportPost);
    } else if (typeof raw.uri === "string") {
      // A single media item standing for a whole post (stories)
      const media = raw as unknown as InstagramExportMedia;
      posts.push({
        title: media.title,
        creation_timestamp: media.creation_timestamp,
        media: [media],
      });
    }
  }

  return posts.filter((p) => p.media.some((m) => m.uri));
}

/**
 * Get a post's caption.
 *
 * Carousel posts carry the caption in the post-level `title`; single-media
 * posts omit it and keep the caption in `media[0].title` instead.
 */
export function getPostCaption(post: InstagramExportPost): string | undefined {
  const caption =
    post.title?.trim() ||
    post.media.find((m) => m.title?.trim())?.title?.trim();
  return caption || undefined;
}

/**
 * Get a post's timestamp in Unix seconds.
 */
export function getPostTimestamp(post: InstagramExportPost): number {
  return (
    post.creation_timestamp ||
    post.media[0]?.creation_timestamp ||
    Math.floor(Date.now() / 1000)
  );
}
