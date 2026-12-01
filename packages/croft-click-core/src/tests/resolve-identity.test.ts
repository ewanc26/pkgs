/**
 * resolveIdentity tries Slingshot first, then resolves directly when Slingshot
 * is unavailable.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveIdentity } from '../auth.js';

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
