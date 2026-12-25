import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyLimitHit, selectPosts } from '../lib/select-posts.js';
import type { ParsedPost } from '../core/types.js';

const post = (minute: number): ParsedPost => {
  const createdAt = new Date(Date.UTC(2025, 0, 1, 0, minute));
  return { id: createdAt.toISOString(), createdAt, caption: '', media: [] };
};
const posts = [post(3), post(1), post(2)];
const times = (list: ParsedPost[]) => list.map((p) => p.createdAt.getUTCMinutes());
const state = (imported: number[], failed: number[] = []) => ({
  importedTimestamps: imported.map((m) => post(m).id),
  skippedTimestamps: [],
  failedTimestamps: failed.map((m) => post(m).id),
});

test('posts are oldest first, or newest first when reversed', () => {
  assert.deepEqual(times(selectPosts(posts, null, {})), [1, 2, 3]);
  assert.deepEqual(times(selectPosts(posts, null, { reverse: true })), [3, 2, 1]);
});

test('a limit counts posts still to do', () => {
  assert.deepEqual(times(selectPosts(posts, state([1]), { limit: 1 })), [2]);
});

test('failed posts are tried again, after the untried ones', () => {
  assert.deepEqual(times(selectPosts(posts, state([], [1]), {})), [2, 3, 1]);
  assert.deepEqual(times(selectPosts(posts, state([], [1]), { limit: 2 })), [2, 3]);
});

test('"tomorrow" is only for a daily limit that was reached', () => {
  assert.equal(dailyLimitHit({ dailyImported: 2 }, 100), false);
  assert.equal(dailyLimitHit({ dailyImported: 100 }, 100), true);
});
