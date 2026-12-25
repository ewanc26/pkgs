import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Client } from '@atproto/lex';
import { BlobWriter, TextReader, ZipWriter, configure } from '@zip.js/zip.js';
import { runImport } from '../lib/browser.js';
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

async function exportOf(...posts: string[][]): Promise<File> {
  const writer = new ZipWriter(new BlobWriter());
  const json = posts.map((uris, i) => ({
    creation_timestamp: 1_735_900_000 + i * 100,
    title: `post ${i}`,
    media: uris.map((uri) => ({ uri, creation_timestamp: 1_735_900_000 + i * 100 })),
  }));
  await writer.add('posts_1.json', new TextReader(JSON.stringify(json)));
  for (const uri of posts.flat()) await writer.add(uri, new TextReader('jpg'));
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
  }: {
    dryRun?: boolean;
    state?: BrowserImportState;
    onState?: (state: BrowserImportState) => void;
    hooks?: Parameters<typeof runImport>[13];
  } = {},
) =>
  runImport(client, file, dryRun, null, 800, undefined, undefined, () => {}, state, onState, 'grain', false, undefined, hooks);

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
