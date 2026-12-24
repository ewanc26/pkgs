import { describe, it } from 'node:test';
import { TokenRefreshError } from '@atproto/oauth-client-node';
import assert from 'node:assert/strict';
import { Client } from '@atproto/lex';
import { PasswordSession } from '@atproto/lex-password-session';
import { publishRecords } from '../publisher.js';
import { isSessionError, SESSION_RETRY } from '../session-error.js';
import type { PlayRecord } from '../types.js';

const records = Array.from({ length: 600 }, (_, n) => ({
  trackName: `Track ${n}`,
  musicServiceUri: 'https://last.fm',
  artists: [{ artistName: 'Artist' }],
  playedTime: new Date(Date.UTC(2024, 0, 1, 0, n)).toISOString(),
})) as PlayRecord[];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A password session whose access token has expired, against a PDS that answers refreshes with `refresh`. */
function expiredSession(refresh: () => Response) {
  const calls = { applyWrites: 0, refreshSession: 0 };
  const session = new PasswordSession(
    {
      service: 'https://pds.test',
      did: 'did:plc:test',
      handle: 'user.test',
      accessJwt: 'old',
      refreshJwt: 'refresh',
    } as never,
    {
      fetch: (async (input: URL | string) => {
        if (String(input).includes('refreshSession')) {
          calls.refreshSession++;
          return refresh();
        }
        calls.applyWrites++;
        return json(400, { error: 'ExpiredToken', message: 'Token has expired' });
      }) as typeof fetch,
    },
  );
  return { client: new Client(session), calls };
}

describe('an import whose session cannot be refreshed', () => {
  SESSION_RETRY.delaysMs = [0, 0];

  for (const [name, refresh, requests] of [
    ['rate limited', () => json(429, { error: 'RateLimitExceeded', message: 'Rate Limit Exceeded' }), 3],
    ['revoked', () => json(400, { error: 'ExpiredToken', message: 'Token has been revoked' }), 1],
  ] as const) {
    it(`gives up on the first batch when the refresh is ${name}`, async () => {
      const { client, calls } = expiredSession(refresh);
      let processed = 0;
      await assert.rejects(
        publishRecords(client, records, false, {
          onProgress: (p) => { processed = p.recordsProcessed; },
          onLog: () => {},
          isCancelled: () => false,
        }),
        /sign in again/i,
      );
      assert.deepEqual(calls, { applyWrites: requests, refreshSession: requests });
      assert.equal(processed, 0);
    });
  }

  it('carries on when one refresh fails and the next works', async () => {
    let failures = 1;
    const { client, calls } = expiredSession(
      () => (failures-- > 0 ? json(502, { error: 'UpstreamFailure' }) : json(401, {})),
    );
    const real = client.xrpc.bind(client);
    let attempts = 0;
    (client as any).xrpc = async (...args: Parameters<typeof real>) =>
      ++attempts === 1 ? real(...args) : { headers: new Headers(), body: {} };

    const result = await publishRecords(client, records.slice(0, 5), false, {
      onProgress: () => {},
      onLog: () => {},
      isCancelled: () => false,
    });
    assert.equal(result.errorCount, 0);
    assert.equal(result.successCount, 5);
    assert.equal(calls.refreshSession, 1);
  });
});

describe('OAuth token failures', () => {
  it('are not waited out as a write quota when the refresh is rate limited', async () => {
    let calls = 0;
    const client = {
      assertDid: 'did:plc:test',
      xrpc: async () => {
        calls++;
        const cause = Object.assign(new Error('Rate limit exceeded'), { errorDescription: 'slow down', status: 429 });
        throw new Error('Unable to fulfill request: Rate limit exceeded', { cause });
      },
    } as unknown as Client;
    await assert.rejects(
      publishRecords(client, records, false, { onProgress: () => {}, onLog: () => {}, isCancelled: () => false }),
      /sign in again/i,
    );
    assert.equal(calls, 3);
  });

  it('are recognised behind the XRPC client wrapper', () => {
    const cause = new TokenRefreshError('did:plc:test', 'refresh failed');
    assert.equal(isSessionError(Object.assign(new Error('fetch'), { cause })), true);
    const refused = Object.assign(new Error('rate limited'), { errorDescription: 'slow down', status: 429 });
    assert.equal(isSessionError(Object.assign(new Error('fetch'), { cause: refused })), true);
    assert.equal(isSessionError(new Error('wrapped', { cause: 'a string' })), false);
    assert.equal(isSessionError(Object.assign(new Error('bad record'), { status: 400, error: 'InvalidRequest', response: {}, payload: {} })), false);
  });
});
