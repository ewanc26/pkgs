/** Which posts a command-line run imports, and in what order. */

import type { ImportState, ParsedPost } from "../core/types.js";
import { progressKey } from "./progress-key.js";

type Progress = Pick<ImportState, "importedTimestamps" | "skippedTimestamps" | "failedTimestamps">;

export function selectPosts(
  posts: ParsedPost[],
  state: Progress | null,
  { reverse, limit }: { reverse?: boolean; limit?: number },
): ParsedPost[] {
  const done = new Set([...(state?.importedTimestamps ?? []), ...(state?.skippedTimestamps ?? [])]);
  const failed = new Set(state?.failedTimestamps ?? []);
  // The failed list wins: an older save keys a post and a story alike.
  for (const time of failed) done.delete(time);

  const rank = (post: ParsedPost) => Number(failed.has(progressKey(post)));
  const remaining = posts
    .filter((post) => !done.has(progressKey(post)))
    .sort((a, b) => (reverse ? -1 : 1) * (a.createdAt.getTime() - b.createdAt.getTime()))
    // Untried posts go first, so ones that keep failing cannot fill a limit.
    .sort((a, b) => rank(a) - rank(b));
  return limit && limit > 0 ? remaining.slice(0, limit) : remaining;
}
