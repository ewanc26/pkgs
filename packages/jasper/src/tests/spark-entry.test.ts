import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Client } from '@atproto/lex';
import { publishSparkEntry } from '../lib/spark-entry.js';
import type { ParsedPost } from '../core/types.js';

const BYTES: Record<string, Uint8Array> = {
  jpg: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
  png: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  heic: new TextEncoder().encode('\0\0\0 ftypheic'),
  mp4: new TextEncoder().encode('\0\0\0 ftypisom'),
  mov: new TextEncoder().encode('\0\0\0 ftypqt  '),
};

function account() {
  const written: any[] = [];
  const types: string[] = [];
  const client = {
    assertDid: 'did:plc:a',
    async call(_method: unknown, params: any) {
      const records = params.writes?.map((write: any) => write.value) ?? [params.record];
      written.push(...records);
      return { results: records.map(() => ({ uri: 'at://x', cid: 'c' })), uri: 'at://x', cid: 'c' };
    },
    async uploadBlob(_data: unknown, options: { encoding: string }) {
      types.push(options.encoding);
      return { body: { blob: { ref: 'blob', mimeType: options.encoding, size: 4 } } };
    },
  };
  return { client: client as unknown as Client, written, types };
}

const post = (files: string[], isStory = false): ParsedPost => ({
  id: '1',
  createdAt: new Date(0),
  caption: 'hello',
  isStory,
  media: files.map((file) => ({
    path: file,
    originalUri: file,
    type: /\.(mp4|mov)$/.test(file) ? 'video' : 'image',
    timestamp: new Date(0),
  })),
});

const publish = (client: Client, entry: ParsedPost) =>
  publishSparkEntry(client, entry, {
    alt: 'alt',
    load: async (media) => BYTES[media.originalUri.split('.')[1]!]!,
    measureImage: async () => ({ width: 1, height: 1 }),
    measureVideo: async () => ({ width: 16, height: 9 }),
  });

test('photos, a video and a story go in with their own types', async () => {
  const { client, written, types } = account();
  for (const entry of [post(['a.png', 'b.jpg']), post(['v.mp4']), post(['s.jpg'], true)]) {
    assert.equal((await publish(client, entry)).success, true);
  }
  assert.deepEqual(written.map((record) => record.media.$type), [
    'so.sprk.media.images',
    'so.sprk.media.video',
    'so.sprk.media.image',
  ]);
  assert.deepEqual(types, ['image/png', 'image/jpeg', 'video/mp4', 'image/jpeg']);
});

for (const [name, files, isStory] of [
  ['13 photos', Array.from({ length: 13 }, (_, i) => `${i}.jpg`), false],
  ['a video beside a photo', ['v.mp4', 'a.jpg'], false],
  ['two videos', ['a.mp4', 'b.mp4'], false],
  ['a QuickTime video', ['v.mov'], false],
  ['a photo Spark cannot take', ['a.jpg', 'b.heic'], false],
  ['a two-photo story', ['a.jpg', 'b.jpg'], true],
] as const) {
  test(`${name} fails whole`, async () => {
    const { client, written, types } = account();
    const result = await publish(client, post([...files], isStory));
    assert.equal(result.success, false);
    assert.ok(result.error);
    assert.deepEqual([written.length, types.length], [0, 0]);
  });
}

test('media that cannot be read fails the whole post', async () => {
  const { client, written } = account();
  const result = await publishSparkEntry(client, post(['a.jpg', 'b.jpg']), {
    alt: '',
    load: async (media) => {
      if (media.originalUri === 'b.jpg') throw new Error('not in the ZIP');
      return BYTES.jpg!;
    },
    measureImage: async () => ({ width: 1, height: 1 }),
    measureVideo: async () => ({ width: 1, height: 1 }),
  });
  assert.equal(result.success, false);
  assert.equal(written.length, 0);
});

test('a post of the wrong shape is refused before any media is read', async () => {
  const { client } = account();
  const entries = [
    post(Array.from({ length: 13 }, (_, i) => `${i}.jpg`)),
    post(['v.mp4', 'a.jpg']),
    post(['a.jpg', 'b.jpg'], true),
  ];
  let loads = 0;
  for (const entry of entries) {
    const result = await publishSparkEntry(client, entry, {
      alt: '',
      load: async () => {
        loads++;
        return BYTES.jpg!;
      },
      measureImage: async () => ({ width: 1, height: 1 }),
      measureVideo: async () => ({ width: 1, height: 1 }),
    });
    assert.equal(result.success, false);
  }
  assert.equal(loads, 0);
});
