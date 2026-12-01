import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { memoryImportStore } from '../import-state-store.js';
import { fileImportStore } from '../node/import-state-file.js';

describe('memoryImportStore', () => {
  it('saves, loads, lists and clears', () => {
    const store = memoryImportStore<{ n: number }>();
    store.save('a', { n: 1 });
    assert.deepEqual(store.load('a'), { n: 1 });
    assert.equal(store.list().length, 1);
    store.clear('a');
    assert.equal(store.load('a'), null);
  });
});

describe('fileImportStore', () => {
  it('round-trips state through a file and honours fileName', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-store-'));
    const store = fileImportStore<{ n: number }>({ dir, fileName: (k) => `import-${k}.json` });
    store.save('k1', { n: 7 });
    assert.ok(fs.existsSync(path.join(dir, 'import-k1.json')));
    assert.deepEqual(store.load('k1'), { n: 7 });
    assert.deepEqual(store.list(), [{ n: 7 }]);
    store.clear('k1');
    assert.equal(store.load('k1'), null);
  });

  it('returns null and an empty list when nothing is saved', () => {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'import-store-')), 'missing');
    const store = fileImportStore<unknown>({ dir });
    assert.equal(store.load('x'), null);
    assert.deepEqual(store.list(), []);
  });

  it('reports save failures through onError instead of throwing', () => {
    const blocker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'import-store-')), 'file');
    fs.writeFileSync(blocker, '');
    const errors: Error[] = [];
    const store = fileImportStore<unknown>({ dir: path.join(blocker, 'sub'), onError: (e) => errors.push(e) });
    store.save('x', {});
    assert.equal(errors.length, 1);
  });
});
