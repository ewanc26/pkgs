import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from '@atproto/lex';
import { logToolkitUse, publishRecords } from '../publisher.js';
import type { MicroblogPost } from '../types.js';
import { generateNextTID, resetTidClock } from '@ewanc26/tid';
import { findPublishedPosts } from '../publisher.js';

const posts = Array.from({ length: 3 }, (_, n) => ({
  originalId: `post-${n}`,
  text: `Post ${n}`,
  createdAt: new Date(Date.UTC(2025, 0, 1, 0, n)).toISOString(),
})) as MicroblogPost[];

function fakeAgent(sent: { rkey: string; text: string }[][], fail = false) {
  return {
    assertDid: 'did:plc:test',
    xrpc: async (_m: unknown, { body }: { body: { writes: { rkey: string; value: { text: string } }[] } }) => {
      if (fail) throw new Error('network down');
      sent.push(body.writes.map((w) => ({ rkey: w.rkey, text: w.value.text })));
      return {
        headers: new Headers(),
        body: { results: body.writes.map((_, i) => ({ uri: `at://did:plc:test/app.bsky.feed.post/${sent.length}-${i}`, cid: `c${sent.length}-${i}` })) },
      };
    },
  } as unknown as Client;
}

const quiet = { onProgress: () => {}, onLog: () => {}, isCancelled: () => false, retryNow: () => true };

describe('opal publisher resume', () => {
  it('skips posts an earlier run published and keeps every record key', async () => {
    // A new page load starts with a fresh TID clock. Keys are only stable from
    // that starting state, so reset it before each run to mirror a reload.
    resetTidClock();
    const first: { rkey: string; text: string }[][] = [];
    await publishRecords(fakeAgent(first), posts, false, quiet);
    const keyByText = new Map(first.flat().map((w) => [w.text, w.rkey]));

    resetTidClock();
    const resumed: { rkey: string; text: string }[][] = [];
    const seed = new Map([['post-0', { uri: 'at://did:plc:test/app.bsky.feed.post/old-0', cid: 'old' }]]);
    const result = await publishRecords(fakeAgent(resumed), posts, false, { ...quiet, alreadyPublished: seed });

    assert.deepEqual(resumed.flat().map((w) => w.text), ['Post 1', 'Post 2']);
    assert.equal(result.successCount, 3);
    assert.equal(resumed.flat()[0].rkey, keyByText.get('Post 1'));
    assert.equal(resumed.flat()[1].rkey, keyByText.get('Post 2'));
  });

  it('reports each published batch so a run can be checkpointed', async () => {
    const published: { originalId: string; uri: string; cid: string }[] = [];
    await publishRecords(fakeAgent([]), posts, false, {
      ...quiet,
      onPublished: (batch) => published.push(...batch),
    });
    assert.deepEqual(published.map((p) => p.originalId), ['post-0', 'post-1', 'post-2']);
    assert.ok(published.every((p) => p.uri.startsWith('at://') && p.cid));
  });

  it('resolves a reply to a post an earlier run published', async () => {
    const sent: { rkey: string; text: string }[][] = [];
    const withReply = posts.map((p, n) => (n === 1 ? { ...p, replyTo: 'opal-internal:post-0' } : p)) as MicroblogPost[];
    const seed = new Map([['post-0', { uri: 'at://did:plc:test/app.bsky.feed.post/old-0', cid: 'old' }]]);
    const result = await publishRecords(fakeAgent(sent), withReply, false, { ...quiet, alreadyPublished: seed });

    assert.deepEqual(sent.flat().map((w) => w.text), ['Post 1', 'Post 2']);
    assert.equal(result.errorCount, 0);
  });
});

describe('opal restart after a terminal restart', () => {
  it('keeps every record key even when the TID clock has moved on', async () => {
    resetTidClock();
    const first: { rkey: string; text: string }[][] = [];
    await publishRecords(fakeAgent(first), posts, false, quiet);
    const keys = first.flat().map((w) => w.rkey);

    // A restarted process can have generated other TIDs first; the keys must not move.
    generateNextTID();
    generateNextTID();
    const later: { rkey: string; text: string }[][] = [];
    await publishRecords(fakeAgent(later), posts, false, quiet);
    assert.deepEqual(later.flat().map((w) => w.rkey), keys);
  });

  it('finds the posts already in the account by their record key', async () => {
    resetTidClock();
    const first: { rkey: string; text: string }[][] = [];
    await publishRecords(fakeAgent(first), posts, false, quiet);
    const keyByText = new Map(first.flat().map((w) => [w.text, w.rkey]));
    // The account holds posts 0 and 2 only.
    const records = [posts[0], posts[2]].map((post) => ({
      uri: `at://did:plc:test/app.bsky.feed.post/${keyByText.get(post.text)}`,
      cid: `cid-${post.originalId}`,
      value: {},
    }));
    const agent = { call: async () => ({ records, cursor: undefined }) } as unknown as Client;

    const found = await findPublishedPosts(agent, 'did:plc:test', posts);
    assert.deepEqual([...found.keys()].sort(), ['post-0', 'post-2']);
    assert.equal(found.get('post-2')!.cid, 'cid-post-2');
  });
});

describe('opal publisher through a 429', () => {
  it('resends the refused posts instead of skipping them', async () => {
    const sent: string[][] = [];
    const client = {
      assertDid: 'did:plc:test',
      xrpc: async (_m: unknown, { body }: { body: { writes: { value: { text: string } }[] } }) => {
        sent.push(body.writes.map((w) => w.value.text));
        if (sent.length === 1) {
          throw Object.assign(new Error('Rate Limit Exceeded'), {
            status: 429,
            headers: new Headers({ 'retry-after': '3600' }),
          });
        }
        return {
          headers: new Headers(),
          body: { results: body.writes.map((_, i) => ({ uri: `at://x/${i}`, cid: 'c' })) },
        };
      },
    } as unknown as Client;

    const result = await publishRecords(client, posts, false, {
      onProgress: () => {},
      onLog: () => {},
      isCancelled: () => false,
      retryNow: () => true,
    });

    assert.deepEqual(result, { successCount: 3, errorCount: 0, cancelled: false });
    assert.deepEqual(sent[1], sent[0]);
  });
});

describe('opal toolkit usage', () => {
  it('records only the number of posts published', async () => {
    const calls: any[] = [];
    const client = { assertDid: 'did:plc:test', call: async (_m: unknown, input: unknown) => { calls.push(input); return {}; } };
    await logToolkitUse(client as unknown as Client, 4);
    assert.equal(calls[0].collection, 'click.croft.toolkit.use');
    assert.equal(calls[0].repo, 'did:plc:test');
    assert.deepEqual(calls[0].record.tool, { $type: 'click.croft.tools.opal', postsImported: 4 });
  });
});
