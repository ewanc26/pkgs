/**
 * resolveIdentity tries Slingshot first, then resolves directly when Slingshot
 * is unavailable.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { identityEndpoints, resolveIdentity } from '../auth.js';

const DID = 'did:plc:abc123';
const PDS = 'https://pds.example';

function stubFetch(routes: Record<string, () => Response>): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    for (const [prefix, make] of Object.entries(routes)) {
      if (url.startsWith(prefix)) return make();
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { fetch: fn, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const didDoc = {
  id: DID,
  alsoKnownAs: ['at://alice.example'],
  service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: PDS }],
};

describe('resolveIdentity', () => {
  it('uses Slingshot when it answers', async () => {
    const { fetch, calls } = stubFetch({
      'https://slingshot.test/': () => json({ did: DID, handle: 'alice.example', pds: PDS }),
    });
    const id = await resolveIdentity('alice.example', { resolverBase: 'https://slingshot.test', fetch });
    assert.deepEqual(id, { did: DID, handle: 'alice.example', pds: PDS });
    assert.equal(calls.length, 1);
  });

  it('falls back to direct resolution when Slingshot fails', async () => {
    const { fetch, calls } = stubFetch({
      'https://slingshot.test/': () => new Response('down', { status: 503 }),
      'https://public.api.bsky.app/': () => json({ did: DID }),
      'https://plc.directory/': () => json(didDoc),
    });
    const id = await resolveIdentity('alice.example', { resolverBase: 'https://slingshot.test', fetch });
    assert.deepEqual(id, { did: DID, handle: 'alice.example', pds: PDS });
    assert.ok(calls.some((c) => c.startsWith('https://plc.directory/')));
  });

  it('resolves a DID directly when Slingshot is disabled', async () => {
    const { fetch, calls } = stubFetch({ 'https://plc.directory/': () => json(didDoc) });
    const id = await resolveIdentity(DID, { resolverBase: null, fetch });
    assert.equal(id.pds, PDS);
    assert.ok(calls.every((c) => !c.includes('slingshot')));
  });

  it('reports the failure when both paths fail', async () => {
    const { fetch } = stubFetch({});
    await assert.rejects(resolveIdentity('nobody.example', { resolverBase: 'https://slingshot.test', fetch }));
  });
});

describe('identityEndpoints', () => {
  it('defaults to the public network', () => {
    assert.deepEqual(identityEndpoints({}), {
      plcUrl: 'https://plc.directory',
      handleResolver: 'https://public.api.bsky.app',
      custom: false,
    });
  });

  it('reads ATPROTO_PLC_URL and ATPROTO_HANDLE_RESOLVER, without trailing slashes', () => {
    assert.deepEqual(
      identityEndpoints({ ATPROTO_PLC_URL: 'https://plc.atmosbox.test/', ATPROTO_HANDLE_RESOLVER: ' https://pds1.atmosbox.test ' }),
      { plcUrl: 'https://plc.atmosbox.test', handleResolver: 'https://pds1.atmosbox.test', custom: true },
    );
  });

  it('rejects a value that is not an http(s) URL', () => {
    assert.throws(() => identityEndpoints({ ATPROTO_PLC_URL: 'plc.atmosbox.test' }), /ATPROTO_PLC_URL must be an http\(s\) URL/);
    assert.throws(() => identityEndpoints({ ATPROTO_HANDLE_RESOLVER: 'ftp://x.test' }), /ATPROTO_HANDLE_RESOLVER/);
  });
});

describe('resolveIdentity on another network', () => {
  const LOCAL_PLC = 'https://plc.atmosbox.test';
  const LOCAL_PDS = 'https://pds1.atmosbox.test';
  const localDoc = {
    ...didDoc,
    alsoKnownAs: ['at://user1.pds1.atmosbox.test'],
    service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: LOCAL_PDS }],
  };

  async function withEnv<T>(env: Record<string, string>, run: () => Promise<T>): Promise<T> {
    const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env);
    try {
      return await run();
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }

  it('resolves a handle and DID through the configured services and skips Slingshot', async () => {
    const { fetch, calls } = stubFetch({
      [`${LOCAL_PDS}/xrpc/com.atproto.identity.resolveHandle`]: () => json({ did: DID }),
      [`${LOCAL_PLC}/${DID}`]: () => json(localDoc),
    });
    const id = await withEnv({ ATPROTO_PLC_URL: LOCAL_PLC, ATPROTO_HANDLE_RESOLVER: LOCAL_PDS }, () =>
      resolveIdentity('user1.pds1.atmosbox.test', { fetch }));
    assert.deepEqual(id, { did: DID, handle: 'user1.pds1.atmosbox.test', pds: LOCAL_PDS });
    assert.deepEqual(calls, [
      `${LOCAL_PDS}/xrpc/com.atproto.identity.resolveHandle?handle=user1.pds1.atmosbox.test`,
      `${LOCAL_PLC}/${DID}`,
    ]);
  });

  it('takes the services as options too', async () => {
    const { fetch, calls } = stubFetch({ [`${LOCAL_PLC}/${DID}`]: () => json(localDoc) });
    const id = await resolveIdentity(DID, { plcUrl: `${LOCAL_PLC}/`, fetch });
    assert.equal(id.pds, LOCAL_PDS);
    assert.deepEqual(calls, [`${LOCAL_PLC}/${DID}`]);
  });

  it('still uses a Slingshot base that is passed explicitly', async () => {
    const { fetch, calls } = stubFetch({
      'https://slingshot.test/': () => json({ did: DID, handle: 'alice.example', pds: PDS }),
    });
    await withEnv({ ATPROTO_PLC_URL: LOCAL_PLC }, () =>
      resolveIdentity('alice.example', { resolverBase: 'https://slingshot.test', fetch }));
    assert.equal(calls.length, 1);
  });
});
