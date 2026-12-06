/**
 * Cleanup flow against a mocked PDS.
 *
 * The unit tests cover the plan and the writes separately; this drives the
 * whole path the way the CLI and web app do — fetch the repo through the
 * session's CAR export, plan the fixes, take a backup, then rewrite the
 * records — with no network and no real repo.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { Client } from '@atproto/lex';
import { CarWriter } from '@ipld/car';
import * as dagCbor from '@ipld/dag-cbor';
import { CID } from 'multiformats/cid';
import { sha256 } from 'multiformats/hashes/sha2';
import {
  analyzeArtistNames,
  applyArtistCleanup,
  buildCleanupBackup,
} from '../cleanup.js';
import type { PlayRecord } from '../types.js';

const DID = 'did:plc:testtesttesttesttesttest';
const PRODUCTION = 'fm.teal.feed.play';
const LEGACY = 'fm.teal.alpha.feed.play';
const CLIENT_AGENT = 'malachite/v0.0.0';

async function block(value: unknown): Promise<{ cid: CID; bytes: Uint8Array }> {
  const bytes = dagCbor.encode(value);
  const cid = CID.createV1(dagCbor.code, await sha256.digest(bytes));
  return { cid, bytes };
}

/**
 * Build a genuine CARv1 repo export with several records across collections,
 * so the MST walk is the real implementation rather than a stub.
 */
async function buildRepoCar(
  records: { collection: string; rkey: string; value: unknown }[]
): Promise<Uint8Array> {
  const blocks = await Promise.all(
    records.map(async (record) => ({ ...record, block: await block(record.value) }))
  );
  const sorted = [...blocks].sort((a, b) => {
    const ka = `${a.collection}/${a.rkey}`;
    const kb = `${b.collection}/${b.rkey}`;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

  const encoder = new TextEncoder();
  const entries: { p: number; k: Uint8Array; v: CID; t: null }[] = [];
  let previous = '';
  for (const item of sorted) {
    const key = `${item.collection}/${item.rkey}`;
    let p = 0;
    while (p < previous.length && p < key.length && previous[p] === key[p]) p++;
    entries.push({ p, k: encoder.encode(key.slice(p)), v: item.block.cid, t: null });
    previous = key;
  }

  const mstBlock = await block({ l: null, e: entries });
  const commitBlock = await block({
    version: 3,
    did: DID,
    data: mstBlock.cid,
    rev: '3labcdefghijk',
    sig: new Uint8Array([1, 2, 3]),
  });

  const { writer, out } = CarWriter.create([commitBlock.cid]);
  const chunks: Uint8Array[] = [];
  const collecting = (async () => {
    for await (const chunk of out) chunks.push(chunk);
  })();

  await writer.put(commitBlock);
  await writer.put(mstBlock);
  for (const item of blocks) await writer.put(item.block);
  await writer.close();
  await collecting;

  return new Uint8Array(Buffer.concat(chunks));
}

/** A 200 response carrying CAR bytes (the DOM BodyInit type wants a buffer view). */
function carResponse(car: Uint8Array): Response {
  return new Response(car as unknown as BodyInit, { status: 200 });
}

function play(artistName: string, trackName = 'A Song'): PlayRecord {
  return {
    $type: PRODUCTION,
    trackName,
    artists: [{ artistName }],
    playedTime: '2021-06-15T20:00:00.000Z',
    submissionClientAgent: CLIENT_AGENT,
    musicServiceUri: 'https://music.youtube.com/',
  };
}

/** A Client-shaped object: CAR reads go through `agent`, writes through `xrpc`. */
function stubClient(car: Uint8Array, writes: any[]) {
  const requests: string[] = [];
  const session = {
    did: DID,
    fetchHandler(path: string) {
      requests.push(path);
      return Promise.resolve(carResponse(car));
    },
  };

  const client = {
    assertDid: DID,
    agent: session,
    xrpc: async (_method: unknown, opts: any) => {
      writes.push(...opts.body.writes);
      return {
        body: { results: opts.body.writes.map(() => ({})) },
        headers: new Headers(),
      };
    },
  } as unknown as Client;

  return { client, requests };
}

const car = await buildRepoCar([
  { collection: PRODUCTION, rkey: '3kaaa', value: play('mgk - Topic') },
  { collection: PRODUCTION, rkey: '3kbbb', value: play('LeetStreet Boys', 'Their Song') },
  { collection: LEGACY, rkey: '3kccc', value: { ...play('Bring Me The Horizon - Topic'), $type: LEGACY } },
]);

describe('cleanup flow over a mocked repo', () => {
  it('plans, backs up and rewrites only the affected production record', async () => {
    const writes: any[] = [];
    const { client, requests } = stubClient(car, writes);

    const plan = await analyzeArtistNames(client);
    assert.strictEqual(plan.scanned, 2, 'legacy records are left to polish');
    assert.strictEqual(plan.changes.length, 1);

    const change = plan.changes[0]!;
    assert.strictEqual(change.rkey, '3kaaa');
    assert.strictEqual(change.before, 'mgk - Topic');
    assert.strictEqual(change.after, 'mgk');

    const backup = buildCleanupBackup(plan, '2026-12-06T00:00:00.000Z');
    assert.strictEqual(backup.records.length, 1);
    assert.strictEqual(backup.records[0]!.rkey, '3kaaa');
    assert.strictEqual(backup.records[0]!.uri, `at://${DID}/${PRODUCTION}/3kaaa`);
    assert.deepStrictEqual(
      (backup.records[0]!.value as PlayRecord).artists,
      [{ artistName: 'mgk - Topic' }],
      'the backup keeps the original name'
    );

    const result = await applyArtistCleanup(client, plan);
    assert.deepStrictEqual(result, { updated: 1, failed: 0 });

    assert.strictEqual(writes.length, 1);
    assert.strictEqual(writes[0].$type, 'com.atproto.repo.applyWrites#update');
    assert.strictEqual(writes[0].collection, PRODUCTION);
    assert.strictEqual(writes[0].rkey, '3kaaa');
    assert.strictEqual(writes[0].value.artists[0].artistName, 'mgk');
    assert.strictEqual(writes[0].value.trackName, 'A Song');
    assert.strictEqual(writes[0].value.playedTime, '2021-06-15T20:00:00.000Z');

    // One CAR download per collection, both through the session.
    assert.strictEqual(requests.length, 2);
    for (const path of requests) {
      assert.ok(path.startsWith('/xrpc/com.atproto.sync.getRepo?'));
      assert.ok(path.includes(encodeURIComponent(DID)));
    }
  });

  it('writes nothing when the repo is already clean', async () => {
    const cleanCar = await buildRepoCar([
      { collection: PRODUCTION, rkey: '3kddd', value: play('mgk') },
    ]);
    const writes: any[] = [];
    const { client } = stubClient(cleanCar, writes);

    const plan = await analyzeArtistNames(client);
    assert.strictEqual(plan.scanned, 1);
    assert.strictEqual(plan.changes.length, 0);

    const result = await applyArtistCleanup(client, plan);
    assert.deepStrictEqual(result, { updated: 0, failed: 0 });
    assert.strictEqual(writes.length, 0);
  });

  it('reports a rejected write without losing the plan', async () => {
    const writes: any[] = [];
    const failingClient = {
      assertDid: DID,
      agent: {
        did: DID,
        fetchHandler: () => Promise.resolve(carResponse(car)),
      },
      xrpc: async (_method: unknown, opts: any) => {
        writes.push(...opts.body.writes);
        return {
          body: { results: opts.body.writes.map(() => ({ error: 'InvalidSwap' })) },
          headers: new Headers(),
        };
      },
    } as unknown as Client;

    const plan = await analyzeArtistNames(failingClient);
    const result = await applyArtistCleanup(failingClient, plan);

    assert.deepStrictEqual(result, { updated: 0, failed: 1 });
    assert.strictEqual(writes.length, 1, 'a rejected record is still attempted');
  });
});
