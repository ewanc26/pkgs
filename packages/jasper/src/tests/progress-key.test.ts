import { test } from "node:test";
import assert from "node:assert/strict";
import { progressKey, renameOldStoryKeys } from "../lib/progress-key.js";
import type { ParsedPost } from "../core/types.js";

const at = (hour: number, isStory = false): ParsedPost => ({
  id: `${hour}${isStory}`,
  caption: "",
  createdAt: new Date(Date.UTC(2025, 0, 1, hour)),
  media: [],
  isStory,
});

test("a post and a story at one time have different keys", () => {
  assert.notEqual(progressKey(at(1)), progressKey(at(1, true)));
});

test("an old story entry is renamed unless a post shares its time", () => {
  const posts = [at(1, true), at(2), at(2, true)];
  const shared = at(2).createdAt.toISOString();
  const state = {
    importedTimestamps: [at(1).createdAt.toISOString(), shared],
    skippedTimestamps: [],
    failedTimestamps: [],
  };
  renameOldStoryKeys(state, posts);
  assert.deepEqual(state.importedTimestamps, [progressKey(at(1, true)), shared]);
});
