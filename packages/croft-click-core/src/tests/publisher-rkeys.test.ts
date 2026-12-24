import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from '@atproto/lex';
import { publishRecords } from '../publisher.js';
import { chronologicalRkeys } from '../tid.js';
import type { PlayRecord } from '../types.js';

const plays: PlayRecord[] = [1, 2, 3].map((n) => ({
  $type: 'fm.teal.feed.play',
  trackName: `Track ${n}`,
  artists: [{ artistName: 'Artist' }],
  playedTime: new Date(Date.UTC(2025, 0, 1, 0, n)).toISOString(),
  submissionClientAgent: 'test',
  musicServiceUri: 'https://example.com',
}));

const callbacks = {
  onProgress: () => {},
  onLog: () => {},
  isCancelled: () => false,
};

type Write = { rkey: string };

function recordingClient(respond: (writes: Write[], call: number) => void) {
  const calls: Write[][] = [];
  const client = {
    assertDid: 'did:plc:test',
    xrpc: async (_m: unknown, { body }: { body: { writes: Write[] } }) => {
      calls.push(body.writes);
      respond(body.writes, calls.length);
      return { headers: new Headers(), body: { results: body.writes.map(() => ({})) } };
    },
  } as unknown as Client;
  return { client, calls };
}

describe('publishRecords rkeys', () => {
  it('derives the same rkeys for the same records in every run', async () => {
    const first = recordingClient(() => {});
    const second = recordingClient(() => {});

    await publishRecords(first.client, plays, false, callbacks);
    await publishRecords(second.client, plays, false, callbacks);

    const rkeys = (calls: Write[][]) => calls.flat().map((write) => write.rkey);
    assert.equal(rkeys(first.calls).length, 3);
    assert.deepEqual(rkeys(second.calls), rkeys(first.calls));
  });

  it('counts a batch the PDS already stores as published', async () => {
    const { client } = recordingClient(() => {
      throw Object.assign(new Error('Record already exists'), { status: 409 });
    });

    const result = await publishRecords(client, plays, false, callbacks);

    assert.deepEqual(result, { successCount: 3, errorCount: 0, cancelled: false });
  });
});

describe('chronologicalRkeys', () => {
  const times = plays.map((play) => play.playedTime);

  it('gives a play the same rkey oldest first and newest first', () => {
    const oldestFirst = chronologicalRkeys(times);
    const newestFirst = chronologicalRkeys([...times].reverse());
    assert.deepEqual([...newestFirst].reverse(), oldestFirst);
  });

  it('keeps a play\'s rkey when earlier plays are already published', () => {
    const all = chronologicalRkeys([...times].reverse());
    const rest = chronologicalRkeys([times[2]!, times[1]!]);
    assert.deepEqual(rest, all.slice(0, 2));
  });

  it('keeps every rkey distinct for plays at the same time', () => {
    const rkeys = chronologicalRkeys([times[0]!, times[0]!, times[1]!]);
    assert.equal(new Set(rkeys).size, 3);
  });
});
