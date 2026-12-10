import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeScopes, scopeCovers } from '../oauth-scope.js';

describe('scopeCovers', () => {
  it('is true when every wanted token was granted', () => {
    assert.equal(scopeCovers('atproto repo:app.bsky.feed.post repo:click.croft.toolkit.use', 'atproto repo:app.bsky.feed.post'), true);
  });

  it('is false when a wanted token is missing', () => {
    assert.equal(scopeCovers('atproto repo:app.bsky.feed.post', 'atproto repo:fm.teal.feed.play'), false);
  });

  it('is false for no granted scope', () => {
    assert.equal(scopeCovers(undefined, 'atproto'), false);
    assert.equal(scopeCovers('', 'atproto'), false);
  });

  it('treats transition:generic and repo:* as covering repo writes', () => {
    assert.equal(scopeCovers('atproto transition:generic', 'atproto repo:fm.teal.feed.play blob:image/*'), true);
    assert.equal(scopeCovers('atproto repo:*', 'atproto repo:fm.teal.feed.play'), true);
    assert.equal(scopeCovers('atproto repo:*', 'atproto blob:image/*'), false);
  });

  it('matches blob wildcards', () => {
    assert.equal(scopeCovers('atproto blob:*/*', 'atproto blob:image/png'), true);
    assert.equal(scopeCovers('atproto blob:image/*', 'atproto blob:image/png'), true);
    assert.equal(scopeCovers('atproto blob:image/png', 'atproto blob:image/*'), false);
    assert.equal(scopeCovers('atproto blob:image/*', 'atproto blob:video/mp4'), false);
  });
});

describe('mergeScopes', () => {
  it('joins scopes without repeats, keeping order', () => {
    assert.equal(
      mergeScopes('atproto repo:app.bsky.feed.post', 'atproto repo:fm.teal.feed.play  repo:app.bsky.feed.post'),
      'atproto repo:app.bsky.feed.post repo:fm.teal.feed.play',
    );
  });

  it('ignores missing scopes', () => {
    assert.equal(mergeScopes(undefined, 'atproto'), 'atproto');
  });
});
