import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { findAccount, listenForCallback, loopbackClientId, oauthFileStore, pickAccount } from '../node/oauth.js';

async function tempFile(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-oauth-'));
  return path.join(dir, 'nested', 'oauth.json');
}

describe('loopbackClientId', () => {
  it('matches the id the CLIs signed in with before the shared module', () => {
    // Malachite's pre-existing client id; sessions are bound to it.
    const scope = 'atproto repo:fm.teal.feed.play repo:fm.teal.alpha.feed.play repo:click.croft.toolkit.use repo:app.rocksky.scrobble';
    const callback = 'http://127.0.0.1:8765/oauth/callback';
    const legacy = `http://localhost?${new URLSearchParams([['redirect_uri', callback], ['scope', scope]])}`;
    assert.equal(loopbackClientId(callback, scope), legacy);
  });
});

describe('oauthFileStore', () => {
  it('persists sessions and states with owner-only permissions', async () => {
    const file = await tempFile();
    const store = oauthFileStore(file);
    await store.sessionStore.set('did:plc:a', { tokenSet: { sub: 'did:plc:a' } } as any);
    await store.stateStore.set('state1', { iss: 'x' } as any);
    await store.setHandle('did:plc:a', 'alice.test');

    const reloaded = oauthFileStore(file);
    assert.deepEqual(await reloaded.sessionStore.get('did:plc:a'), { tokenSet: { sub: 'did:plc:a' } });
    assert.deepEqual(await reloaded.stateStore.get('state1'), { iss: 'x' });
    assert.equal((await reloaded.load()).handles['did:plc:a'], 'alice.test');

    if (process.platform !== 'win32') {
      assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
    }

    await reloaded.stateStore.del('state1');
    assert.equal(await reloaded.stateStore.get('state1'), undefined);
  });

  it('keeps every write when several happen at once', async () => {
    const store = oauthFileStore(await tempFile());
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => store.stateStore.set(`s${i}`, { i } as any)),
    );
    assert.equal(Object.keys((await store.load()).states).length, 10);
  });

  it('reads a missing or corrupt file as empty', async () => {
    const file = await tempFile();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, '{not json');
    assert.deepEqual(await oauthFileStore(file).load(), { states: {}, sessions: {}, handles: {} });
  });
});

describe('pickAccount', () => {
  const data = {
    sessions: { 'did:plc:a': {} as any, 'did:plc:b': {} as any },
    handles: { 'did:plc:a': 'alice.test' },
  };

  it('finds an account by DID or by stored handle', () => {
    assert.equal(pickAccount(data, 'did:plc:b'), 'did:plc:b');
    assert.equal(pickAccount(data, '@Alice.Test'), 'did:plc:a');
    assert.equal(pickAccount(data, 'nobody.test'), null);
  });

  it('uses the only account when none is named', () => {
    assert.equal(pickAccount({ sessions: { 'did:plc:a': {} as any }, handles: {} }), 'did:plc:a');
    assert.equal(pickAccount({ sessions: {}, handles: {} }), null);
  });

  it('refuses to guess between several accounts', () => {
    assert.throws(() => pickAccount(data), /Several accounts are signed in \(alice\.test, did:plc:b\)/);
  });
});

describe('listenForCallback', () => {
  const port = 18_000 + Math.floor(Math.random() * 1000);

  it('returns the redirect query parameters', async () => {
    const server = await listenForCallback(port, { title: 'Test', timeoutMs: 5_000 });
    const notFound = await fetch(`http://127.0.0.1:${port}/elsewhere`);
    assert.equal(notFound.status, 404);
    const res = await fetch(`http://127.0.0.1:${port}/oauth/callback?code=abc&state=xyz&iss=https%3A%2F%2Fpds.test`);
    assert.equal(res.status, 200);
    const params = await server.params;
    assert.equal(params.get('code'), 'abc');
    assert.equal(params.get('state'), 'xyz');
  });

  it('rejects with the error the authorisation server sent, escaped in the page', async () => {
    const server = await listenForCallback(port + 1, { title: 'Test', timeoutMs: 5_000 });
    const res = await fetch(`http://127.0.0.1:${port + 1}/oauth/callback?error=access_denied&error_description=%3Cb%3Eno%3C%2Fb%3E`);
    assert.ok(!(await res.text()).includes('<b>no</b>'));
    await assert.rejects(server.params, /Sign-in was not completed: <b>no<\/b>/);
  });

  it('reports a busy port', async () => {
    const first = await listenForCallback(port + 2, { title: 'Test', timeoutMs: 5_000 });
    await assert.rejects(listenForCallback(port + 2, { title: 'Test', timeoutMs: 5_000 }), /already in use/);
    first.close();
  });

  it('times out', async () => {
    const server = await listenForCallback(port + 3, { title: 'Test', timeoutMs: 50 });
    await assert.rejects(server.params, /Timed out/);
  });
});

describe('findAccount', () => {
  const data = {
    sessions: { 'did:plc:a': {} as any, 'did:plc:b': {} as any },
    handles: { 'did:plc:a': 'alice.test' },
  };
  const resolver = (map: Record<string, string>) => async (handle: string) => {
    const did = map[handle];
    if (!did) throw new Error('not found');
    return did;
  };

  it('uses the handle map without resolving', async () => {
    const found = await findAccount(data, 'alice.test', async () => assert.fail('resolved'));
    assert.deepEqual(found, { did: 'did:plc:a' });
  });

  it('resolves a handle missing from the map, for a session signed in by DID', async () => {
    assert.deepEqual(await findAccount(data, 'bob.test', resolver({ 'bob.test': 'did:plc:b' })), {
      did: 'did:plc:b',
      resolvedHandle: 'bob.test',
    });
  });

  it('returns null for a handle that resolves to an account not signed in, or not at all', async () => {
    assert.equal(await findAccount(data, 'carol.test', resolver({ 'carol.test': 'did:plc:c' })), null);
    assert.equal(await findAccount(data, 'nobody.test', resolver({})), null);
    assert.equal(await findAccount({ sessions: {}, handles: {} }, 'bob.test', async () => assert.fail('resolved')), null);
  });
});
