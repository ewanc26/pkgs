import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { artistOverrideKey } from '@ewanc26/croft-click-core';
import { readArtistOverrides } from '../lib/artist-overrides.js';

const ID = '0b4ce270-c8f2-44a3-8c7b-4f0586d8c69b';

describe('readArtistOverrides', () => {
  const write = (t: { after: (fn: () => void) => void }, content: unknown) => {
    const dir = mkdtempSync(join(tmpdir(), 'malachite-overrides-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'artists.json');
    writeFileSync(file, JSON.stringify(content));
    return file;
  };

  it('reads keep, MBIDs (UUID or URL) and names', (t) => {
    const overrides = readArtistOverrides(write(t, {
      'оркестр': 'keep',
      'Some Artist': { mbid: `https://musicbrainz.org/artist/${ID}` },
      'Kenshi Yonezu': { mbid: ID.toUpperCase(), name: ' Kenshi Yonezu ' },
    }));

    assert.deepEqual(overrides.get(artistOverrideKey('ОРКЕСТР')), {});
    assert.deepEqual(overrides.get(artistOverrideKey('some artist')), { artistMbId: `mbid:${ID}` });
    assert.deepEqual(overrides.get(artistOverrideKey('Kenshi Yonezu')), { artistName: 'Kenshi Yonezu', artistMbId: `mbid:${ID}` });
  });

  it('rejects a bad MBID, an unknown field and a non-object file', (t) => {
    assert.throws(() => readArtistOverrides(write(t, { A: { mbid: 'nope' } })), /not a MusicBrainz ID/);
    assert.throws(() => readArtistOverrides(write(t, { A: { mibd: ID } })), /unknown field\(s\) mibd/);
    assert.throws(() => readArtistOverrides(write(t, ['A'])), /JSON object/);
    assert.throws(() => readArtistOverrides(write(t, { A: 'skip' })), /expected "keep"/);
  });
});
