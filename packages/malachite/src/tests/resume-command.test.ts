import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'path';
import { resumeCommand, toArgs } from '../lib/cli.js';
import { listenBrainzSnapshotDir } from '../lib/listenbrainz.js';

const self = ['/home/me/malachite/dist/malachite.mjs'];

describe('resume command for a terminal restart', () => {
  it('runs the same task again, by absolute path, with the flags as given', () => {
    assert.deepEqual(
      resumeCommand({ mode: 'tidy', 'unresolved-apple': 'stop', handle: 'me.bsky.social', 'tidy-fields': 'albums', 'dry-run': false, verbose: true, 'dedup-window': 90 }, self, {}),
      [...self, '--mode', 'tidy', '--handle', 'me.bsky.social', '--tidy-fields', 'albums', '--verbose', '--dedup-window', '90'],
    );
  });

  it('comes back on the full screen when it was run as malachite tui', () => {
    assert.deepEqual(resumeCommand({ tui: true, mode: 'tidy' }, self, {}), [...self, 'tui', '--mode', 'tidy']);
    assert.deepEqual(resumeCommand({ tui: false, mode: 'tidy' }, self, {}), [...self, '--mode', 'tidy']);
  });

  it('stays in plain text when --no-tui was given', () => {
    const args = toArgs({ mode: 'tidy', 'no-tui': true });
    assert.ok(resumeCommand({ ...args, tui: true }, self, {})!.includes('--no-tui'));
    assert.ok(!resumeCommand(toArgs({ mode: 'tidy' }), self, {})!.includes('--no-tui'));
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

  it('fetches ListenBrainz again on a restart rather than reusing a snapshot a kill left behind', () => {
    const snapshot = path.join(listenBrainzSnapshotDir(), 'me.jsonl');
    const env = { LISTENBRAINZ_TOKEN: 't' };
    assert.deepEqual(
      resumeCommand({ mode: 'listenbrainz', 'listenbrainz-token': 't', input: snapshot }, self, env),
      [...self, '--mode', 'listenbrainz'],
      'the snapshot is not passed back',
    );
    assert.deepEqual(
      resumeCommand({ mode: 'listenbrainz', 'listenbrainz-token': 't', input: '/home/me/export.json' }, self, env),
      [...self, '--mode', 'listenbrainz', '--input', '/home/me/export.json'],
      'a file the user gave is still resumed',
    );
    assert.ok(
      !resumeCommand({ mode: 'listenbrainz', 'listenbrainz-token': 't', input: snapshot, yes: true }, self, env)!.includes('--input'),
      'after the fetch, with yes, the snapshot is still not passed back',
    );
  });
});
