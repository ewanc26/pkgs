import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Client } from '@atproto/lex';
import { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter, configure } from '@zip.js/zip.js';
import { organizeOrphanPhotos, runImport } from '../lib/browser.js';
import { clearBrowserImportState, getBrowserRemainingPosts, loadBrowserImportStateFor } from '../lib/browser-import-state.js';
import type { BrowserImportState } from '../lib/browser-import-state.js';

configure({ useWebWorkers: false });

// The browser APIs the importer leans on.
const stored = new Map<string, string>();
Object.assign(globalThis, {
  window: globalThis,
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  },
  // Stands in for the <video> element that measures a video.
  document: {
    createElement: () => {
      const video = {
        videoWidth: 4,
        videoHeight: 4,
        onloadedmetadata: undefined as (() => void) | undefined,
        set src(_: string) {
          queueMicrotask(() => video.onloadedmetadata?.());
        },
      };
      return video;
    },
  },
  Image: class {
    naturalWidth = 4;
    naturalHeight = 4;
    onload?: () => void;
    set src(_: string) {
      queueMicrotask(() => this.onload?.());
    }
  },
});
beforeEach(() => stored.clear());

interface Write {
  collection: string;
  rkey: string;
  value: Record<string, unknown>;
}

/** An account that records each write call, and can refuse the nth upload. */
function account(did: string, { failUpload = 0 } = {}) {
  const commits: Write[][] = [];
  let uploads = 0;
  const client = {
    assertDid: did,
    async call(_method: unknown, params: any) {
      if (params.writes) {
        commits.push(params.writes);
        return {
          results: params.writes.map((write: Write) => ({
            uri: `at://${did}/${write.collection}/${write.rkey}`,
            cid: 'cid',
          })),
        };
      }
      // The usage record written after an import is not part of any post.
      if (params.collection === 'click.croft.toolkit.use') return {};
      if (params.record) {
        commits.push([{ collection: params.collection, rkey: params.rkey, value: params.record }]);
        return { uri: `at://${did}/${params.collection}/${params.rkey}`, cid: 'cid' };
      }
      return { records: [] };
    },
    async uploadBlob() {
      if (++uploads === failUpload) throw new Error('upload refused');
      return { body: { blob: { ref: `blob${uploads}`, mimeType: 'image/jpeg', size: 3 } } };
    },
  };
  return { client: client as unknown as Client, commits };
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const MP4 = new TextEncoder().encode('\0\0\0 ftypisom\0\0');
const MOV = new TextEncoder().encode('\0\0\0 ftypqt  \0\0');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A file's bytes go by its name: `.png`, `.mp4`, `.mov`, else JPEG. */
const bytes = (uri: string) =>
  uri.endsWith('.png') ? PNG : uri.endsWith('.mp4') ? MP4 : uri.endsWith('.mov') ? MOV : JPEG;

async function sparkExport(posts: string[][], stories: string[][] = []): Promise<File> {
  const writer = new ZipWriter(new BlobWriter());
  const entries = (list: string[][]) =>
    list.map((uris, i) => ({
      creation_timestamp: 1_735_900_000 + i * 100,
      title: `post ${i}`,
      media: uris.map((uri) => ({ uri, creation_timestamp: 1_735_900_000 + i * 100 })),
    }));
  await writer.add('posts_1.json', new TextReader(JSON.stringify(entries(posts))));
  if (stories.length) await writer.add('content/stories_1.json', new TextReader(JSON.stringify(entries(stories))));
  for (const uri of [...posts, ...stories].flat()) await writer.add(uri, new Uint8ArrayReader(bytes(uri)));
  return new File([await writer.close()], 'spark.zip', { lastModified: 1 });
}

const spark = (client: Client, file: File, { hooks = {}, state }: { hooks?: Parameters<typeof runImport>[13]; state?: BrowserImportState } = {}) =>
  runImport(client, file, false, null, 800, undefined, undefined, () => {}, state, undefined, 'spark', false, undefined, hooks);

const records = (commits: Write[][]) => commits.flat().map((write) => write.value as any);

test('a Spark image story holds one image, not a list', async () => {
  const { client, commits } = account('did:plc:a');
  await spark(client, await sparkExport([], [['s.jpg']]));
  assert.equal(records(commits)[0].media.$type, 'so.sprk.media.image');
});

test('a Spark post keeps the type of each image', async () => {
  const { client, commits } = account('did:plc:a');
  const types: string[] = [];
  const upload = (client as any).uploadBlob;
  (client as any).uploadBlob = async (_data: unknown, options: { encoding: string }) => {
    types.push(options.encoding);
    return upload();
  };
  await spark(client, await sparkExport([['1.png', '2.jpg']]));
  assert.deepEqual(types, ['image/png', 'image/jpeg']);
  assert.equal(commits.length, 1);
});

for (const [name, media] of [
  ['more than 12 images', Array.from({ length: 13 }, (_, i) => `${i}.jpg`)],
  ['a video among photos', ['v.mp4', '1.jpg']],
  ['two videos', ['a.mp4', 'b.mp4']],
  ['a QuickTime video', ['v.mov']],
] as const) {
  test(`a Spark post with ${name} fails whole`, async () => {
    const { client, commits } = account('did:plc:a');
    const result = await spark(client, await sparkExport([[...media]]));
    assert.equal(commits.length, 0);
    assert.equal(result.errors, 1);
    assert.equal(result.state!.importedTimestamps.length, 0);
  });
}

test('a Spark post and story at one time are tracked apart', async () => {
  const { client } = account('did:plc:a', { failUpload: 2 });
  const file = await sparkExport([['1.jpg']], [['s.jpg']]);
  const first = await spark(client, file);
  assert.equal(getBrowserRemainingPosts(first.state!), 1);
  const next = await spark(client, file, { state: first.state });
  assert.equal(next.photosImported, 1);
});

test('a stop during a Spark upload is not a failure', async () => {
  const { client, commits } = account('did:plc:a');
  let stop = false;
  (client as any).uploadBlob = async () => {
    stop = true;
    throw new Error('dropped');
  };
  const result = await spark(client, await sparkExport([['1.jpg']]), { hooks: { isCancelled: () => stop } });
  assert.equal(commits.length, 0);
  assert.equal(result.errors, 0);
});

test('Spark and Grain keep their own progress', async () => {
  const { client } = account('did:plc:a');
  const file = await sparkExport([['1.jpg'], ['2.jpg']]);
  await runImport(client, file, false, null, 800, undefined, undefined, () => {}, undefined, undefined, 'grain', false, 1);
  await spark(client, file);
  assert.equal(loadBrowserImportStateFor('grain', 'did:plc:a')!.importedTimestamps.length, 1);
  assert.equal(loadBrowserImportStateFor('spark', 'did:plc:a')!.importedTimestamps.length, 2);
  assert.equal(loadBrowserImportStateFor('spark', 'did:plc:b'), null);
  clearBrowserImportState({ target: 'spark', did: 'did:plc:a' });
  assert.equal(loadBrowserImportStateFor('spark', 'did:plc:a'), null);
  assert.equal(loadBrowserImportStateFor('grain', 'did:plc:a')!.importedTimestamps.length, 1);
});

test('a save made before runs were kept apart survives another import', async () => {
  const { client } = account('did:plc:a');
  const file = await sparkExport([['1.jpg'], ['2.jpg']]);
  await runImport(client, file, false, null, 800, undefined, undefined, () => {}, undefined, undefined, 'grain', false, 1);
  stored.delete('jasper_import_states');
  await spark(client, file);
  assert.equal(loadBrowserImportStateFor('grain', 'did:plc:a')!.importedTimestamps.length, 1);
});

test('an old save that names no account can be cleared', () => {
  const save = { target: 'grain', galleryUri: '', createdAt: new Date().toISOString() };
  stored.set('jasper_import_state', JSON.stringify(save));
  clearBrowserImportState({ target: 'grain', did: 'did:plc:a' });
  assert.equal(stored.get('jasper_import_state'), undefined);
});

test('a story saved under its plain time is not counted twice', async () => {
  const { client } = account('did:plc:a');
  const file = await sparkExport([], [['s.jpg']]);
  const first = await spark(client, file);
  const [time] = first.state!.importedTimestamps;
  const old = { ...first.state!, importedTimestamps: [time!.replace('story:', '')] };
  const next = await spark(client, file, { state: old });
  assert.equal(next.photosImported, 0);
  assert.equal(getBrowserRemainingPosts(next.state!), 0);
  assert.equal(next.state!.skippedTimestamps.length, 0);
});

async function exportOf(...posts: string[][]): Promise<File> {
  const writer = new ZipWriter(new BlobWriter());
  const json = posts.map((uris, i) => ({
    creation_timestamp: 1_735_900_000 + i * 100,
    title: `post ${i}`,
    media: uris.map((uri) => ({ uri, creation_timestamp: 1_735_900_000 + i * 100 })),
  }));
  await writer.add('posts_1.json', new TextReader(JSON.stringify(json)));
  for (const uri of posts.flat()) await writer.add(uri, new Uint8ArrayReader(JPEG));
  return new File([await writer.close()], 'export.zip');
}

const run = (
  client: Client,
  file: File,
  {
    dryRun = false,
    state,
    onState,
    hooks,
    totalLimit,
  }: {
    totalLimit?: number;
    dryRun?: boolean;
    state?: BrowserImportState;
    onState?: (state: BrowserImportState) => void;
    hooks?: Parameters<typeof runImport>[13];
  } = {},
) =>
  runImport(client, file, dryRun, null, 800, undefined, undefined, () => {}, state, onState, 'grain', false, totalLimit, hooks);

test('a post is one commit: its gallery, photos and items', async () => {
  const { client, commits } = account('did:plc:a');
  const result = await run(client, await exportOf(['1.jpg', '2.jpg']));
  assert.equal(commits.length, 1);
  assert.deepEqual(
    commits[0]!.map((write) => write.collection.split('.').pop()).sort(),
    ['gallery', 'item', 'item', 'photo', 'photo'],
  );
  const gallery = commits[0]!.find((write) => write.collection.endsWith('.gallery'))!;
  const items = commits[0]!.filter((write) => write.collection.endsWith('.item'));
  assert.deepEqual(items.map((item) => item.value.position), [0, 1]);
  for (const item of items) {
    assert.equal(item.value.gallery, `at://did:plc:a/${gallery.collection}/${gallery.rkey}`);
  }
  assert.equal(result.photosImported, 2);
  assert.equal(result.galleryItemsCreated, 2);
});

test('a post that cannot be finished leaves nothing behind', async () => {
  const { client, commits } = account('did:plc:a', { failUpload: 2 });
  const result = await run(client, await exportOf(['1.jpg', '2.jpg'], ['3.jpg']));
  assert.equal(commits.length, 1);
  assert.equal(commits[0]!.filter((write) => write.collection.endsWith('.photo')).length, 1);
  assert.equal(result.photosImported, 1);
  assert.equal(result.errors, 2);
});

test('a stop between uploads writes nothing', async () => {
  const { client, commits } = account('did:plc:a');
  let stop = false;
  const upload = (client as any).uploadBlob;
  (client as any).uploadBlob = async () => {
    stop = true;
    return upload();
  };
  const result = await run(client, await exportOf(['1.jpg', '2.jpg']), {
    hooks: { isCancelled: () => stop },
  });
  assert.equal(commits.length, 0);
  assert.equal(result.errors, 0);
});

test('a dry run records no progress', async () => {
  const { client, commits } = account('did:plc:a');
  let saved: BrowserImportState | undefined;
  const file = await exportOf(['1.jpg']);
  await run(client, file, { dryRun: true, onState: (state) => (saved = state) });
  assert.equal(commits.length, 0);
  assert.equal(saved, undefined);
  assert.equal(stored.size, 0);
});

test('progress is only resumed on the account that made it', async () => {
  const file = await exportOf(['1.jpg']);
  let saved: BrowserImportState | undefined;
  await run(account('did:plc:a').client, file, { onState: (state) => (saved = state) });
  assert.equal(saved?.did, 'did:plc:a');

  const same = account('did:plc:a');
  await run(same.client, file, { state: structuredClone(saved) });
  assert.equal(same.commits.length, 0);

  const other = account('did:plc:b');
  await run(other.client, file, { state: structuredClone(saved) });
  assert.equal(other.commits.length, 1);
});

test('a stop during the duplicate check keeps the saved progress', async () => {
  const file = await exportOf(['1.jpg']);
  let saved: BrowserImportState | undefined;
  await run(account('did:plc:a').client, file, { onState: (state) => (saved = state) });

  const { client } = account('did:plc:a');
  (client as any).call = async () => {
    throw new Error('Import cancelled');
  };
  const result = await run(client, file, { state: saved, hooks: { isCancelled: () => true } });
  assert.equal(result.state, saved);
});

test('a resume tries a failed post again', async () => {
  const file = await exportOf(['1.jpg']);
  let saved: BrowserImportState | undefined;
  await run(account('did:plc:a', { failUpload: 1 }).client, file, { onState: (state) => (saved = state) });
  assert.equal(saved?.failedTimestamps.length, 1);

  const again = account('did:plc:a');
  const result = await run(again.client, file, { state: saved });
  assert.equal(again.commits.length, 1);
  assert.equal(result.state?.failedTimestamps.length, 0);
});

test('a Spark import saves its progress', async () => {
  let saved: BrowserImportState | undefined;
  await runImport(account('did:plc:a').client, await exportOf(['1.jpg']), false, null, 800, undefined,
    undefined, () => {}, undefined, (state) => (saved = state), 'spark');
  assert.equal(saved?.did, 'did:plc:a');
  assert.equal(saved?.importedTimestamps.length, 1);
});

const savedFor = (patch: Partial<BrowserImportState>): BrowserImportState => ({
  ...(JSON.parse(stored.get('jasper_import_state')!) as BrowserImportState),
  ...patch,
});

test('failed posts still count as remaining', async () => {
  const { client } = account('did:plc:a', { failUpload: 1 });
  const result = await run(client, await exportOf(['1.jpg'], ['2.jpg']));
  assert.equal(getBrowserRemainingPosts(result.state!), 1);
});

test('a total limit reaches untried posts before failed ones', async () => {
  const { client, commits } = account('did:plc:a', { failUpload: 1 });
  const file = await exportOf(['1.jpg'], ['2.jpg']);
  const first = await run(client, file, { totalLimit: 1 });
  assert.equal(first.errors, 1);
  const next = await run(client, file, { totalLimit: 1, state: first.state });
  assert.equal(next.photosImported, 1);
  // The second post, not the one that failed.
  const photo = commits.at(-1)!.find((write) => write.collection.endsWith('.photo'))!;
  assert.equal(photo.value.createdAt, new Date(1_735_900_100_000).toISOString());
  assert.equal(getBrowserRemainingPosts(next.state!), 1);
});

test('a failure sharing its time with an imported post is tried again', async () => {
  const { client } = account('did:plc:a');
  const file = await exportOf(['1.jpg']);
  await run(client, file);
  const time = savedFor({}).importedTimestamps[0]!;
  const again = await run(client, file, { state: savedFor({ failedTimestamps: [time] }) });
  assert.equal(again.photosImported, 1);
});


test('orphan photos are added after the gallery items already there', async () => {
  const positions: number[] = [];
  const client = {
    assertDid: 'did:plc:a',
    async call(_method: unknown, params: any) {
      if (params.record) positions.push(params.record.position);
      if (params.writes) positions.push(...params.writes.map((write: Write) => write.value.position));
      if (params.writes) return { results: params.writes.map(() => ({ uri: 'at://x', cid: 'cid' })) };
      if (params.record) return { uri: 'at://x', cid: 'cid' };
      return {
        records: [
          { uri: 'at://i/0', value: { gallery: 'at://g', position: 3 } },
          { uri: 'at://i/1', value: { gallery: 'at://other', position: 9 } },
        ],
      };
    },
  };
  await organizeOrphanPhotos(client as unknown as Client, 'at://g', ['at://p/1', 'at://p/2']);
  assert.deepEqual(positions, [4, 5]);
});


test('a photo over the Grain size limit fails its post instead of being uploaded', async () => {
  const { client, commits } = account('did:plc:a');
  const writer = new ZipWriter(new BlobWriter());
  await writer.add('posts_1.json', new TextReader(JSON.stringify([
    { creation_timestamp: 1_735_900_000, title: 'big', media: [{ uri: 'big.jpg', creation_timestamp: 1_735_900_000 }] },
  ])));
  await writer.add('big.jpg', new TextReader('x'.repeat(1_000_001)));
  const result = await run(client, new File([await writer.close()], 'export.zip'));
  assert.equal(commits.length, 0);
  assert.equal(result.errors, 1);
});
