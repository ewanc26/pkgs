import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resumeCommand } from '../lib/cli.js';

const self = ['/home/me/malachite/dist/malachite.mjs'];

describe('resume command for a terminal restart', () => {
  it('runs the same task again, by absolute path, with the flags as given', () => {
    assert.deepEqual(
      resumeCommand({ mode: 'tidy', 'unresolved-apple': 'stop', handle: 'me.bsky.social', 'tidy-fields': 'albums', 'dry-run': false, verbose: true, 'dedup-window': 90 }, self, {}),
      [...self, '--mode', 'tidy', '--handle', 'me.bsky.social', '--tidy-fields', 'albums', '--verbose', '--dedup-window', '90'],
    );
  });

  it('skips a question only once it was answered yes', () => {
    assert.ok(!resumeCommand({ mode: 'deduplicate' }, self, {})!.includes('--yes'));
    assert.ok(resumeCommand({ mode: 'deduplicate', yes: true }, self, {})!.includes('--yes'));
  });

  it('never starts over, repeats a one-off action, or stores a secret', () => {
    const argv = resumeCommand({ input: 'scrobbles.csv', fresh: true, 'allow-unresolved-apple': true, 'unresolved-apple': 'allow' }, self, {})!;
    assert.deepEqual(argv, [...self, '--input', 'scrobbles.csv', '--unresolved-apple', 'allow']);
    assert.equal(resumeCommand({ 'clear-cache': true, handle: 'me' }, self, {}), null);
    assert.equal(resumeCommand({ 'lastfm-user': 'me', 'lastfm-api-key': 'k' }, self, {}), null, 'the key came from a flag or a prompt');
    assert.deepEqual(
      resumeCommand({ 'lastfm-user': 'me', 'lastfm-api-key': 'k' }, self, { LASTFM_API_KEY: 'k' }),
      [...self, '--lastfm-user', 'me'],
      'the key comes back with the environment',
    );
  });

  it('fetches from Last.fm again rather than reading the old download', () => {
    assert.deepEqual(
      resumeCommand({ 'lastfm-user': 'me', input: '/tmp/malachite-lastfm-123.csv' }, self, { LASTFM_API_KEY: 'k' }),
      [...self, '--lastfm-user', 'me'],
    );
  });
});
