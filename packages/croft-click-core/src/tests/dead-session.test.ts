import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@atproto/lex';
import { PasswordSession } from '@atproto/lex-password-session';
import { publishRecords } from '../publisher.js';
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
  for (const [name, refresh] of [
    ['rate limited', () => json(429, { error: 'RateLimitExceeded', message: 'Rate Limit Exceeded' })],
    ['revoked', () => json(400, { error: 'ExpiredToken', message: 'Token has been revoked' })],
  ] as const) {
    it(`stops at the first batch when the refresh is ${name}`, async () => {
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
      assert.deepEqual(calls, { applyWrites: 1, refreshSession: 1 });
      assert.equal(processed, 0);
    });
  }
});
