/** How saved progress names each entry of an export, on the web and the command line. */

import type { ImportState, ParsedPost } from "../core/types.js";

type Progress = Pick<ImportState, "importedTimestamps" | "skippedTimestamps" | "failedTimestamps">;

/** A post and a story can share a time, so progress keeps them apart. */
export function progressKey(post: ParsedPost): string {
  const time = post.createdAt.toISOString();
  return post.isStory ? `story:${time}` : time;
}

/**
 * Stories used to be saved under the plain time. Where only a story has that
 * time, rename the entry, or it would be checked and counted a second time.
 */
export function renameOldStoryKeys(state: Progress, posts: ParsedPost[]): void {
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
