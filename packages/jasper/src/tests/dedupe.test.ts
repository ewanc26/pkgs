import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Client } from '@atproto/lex';
import { getExistingPhotos } from '../lib/publisher.js';
import { getExistingSparkPosts } from '../lib/spark-publisher.js';
import { getExistingSparkStories } from '../lib/spark-story-publisher.js';

const refusing = {
  assertDid: 'did:plc:abc',
  call: async () => {
    throw new Error('offline');
  },
} as unknown as Client;

test('a failed duplicate check stops the import', async () => {
  for (const check of [getExistingPhotos, getExistingSparkPosts, getExistingSparkStories]) {
    await assert.rejects(check(refusing), /nothing was imported: offline/);
  }
});
