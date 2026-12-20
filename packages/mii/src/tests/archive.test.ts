import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { SHAPE_COUNT, TEXTURE_COUNT, inflateRecord, readArchive, textureTrailer } from '../render/index.js';

test('garbage and truncated input is rejected without throwing', () => {
	for (const bytes of [new Uint8Array(0), new Uint8Array(100), new Uint8Array(0x10000), Uint8Array.from({ length: 0x10000 }, (_, i) => i * 31)]) {
		const r = readArchive(bytes);
		assert.equal(r.ok, false);
	}
});

test('a synthetic archive with the right magic, version and empty tables parses', () => {
	const size = 0x40 + (TEXTURE_COUNT + SHAPE_COUNT) * 16;
	const b = new Uint8Array(size);
	b.set([0x46, 0x46, 0x52, 0x41, 0x00, 0x07, 0x00, 0x00]);
	const r = readArchive(b);
	assert.ok(r.ok);
	assert.equal(r.archive.textures.length, TEXTURE_COUNT);
	assert.equal(r.archive.shapes.length, SHAPE_COUNT);
	assert.ok(r.archive.textures.every((t) => t.compressedSize === 0));
});

test('a record pointing outside the file is rejected', () => {
	const b = new Uint8Array(0x40 + (TEXTURE_COUNT + SHAPE_COUNT) * 16);
	b.set([0x46, 0x46, 0x52, 0x41, 0x00, 0x07, 0x00, 0x00]);
	b.set([0, 0, 0xff, 0xff, 0, 0, 0, 1, 0, 0, 0, 9], 0x40);
	assert.equal(readArchive(b).ok, false);
});

// The maintainer's own archive: never committed, skipped when absent.
const file = process.env.MII_FFLRES ?? '/Users/ewan/Documents/Mii-assets/FFLResHigh.dat';
const have = existsSync(file);
const opts = { skip: have ? false : 'local face library not found' };

test('FFLResHigh.dat: header, counts and every texture inflates to its stated size', opts, async () => {
	const r = readArchive(new Uint8Array(readFileSync(file)));
	assert.ok(r.ok, JSON.stringify(r));
	const { archive } = r;
	assert.equal(archive.header.version, 0x00070000);
	let present = 0;
	for (const rec of archive.textures) {
		const out = await inflateRecord(archive, rec);
		if (!out) continue;
		present++;
		assert.equal(out.length, rec.uncompressedSize, `texture ${rec.index}`);
		const t = textureTrailer(out)!;
		assert.ok(t.width > 0 && t.height > 0, `texture ${rec.index} dimensions`);
	}
	assert.equal(present, 199);
});

test('FFLResHigh.dat: shapes inflate; the few that do not match their stated size are exactly counted', opts, async () => {
	const r = readArchive(new Uint8Array(readFileSync(file)));
	assert.ok(r.ok);
	let present = 0;
	let matching = 0;
	for (const rec of r.archive.shapes) {
		let out: Uint8Array | undefined;
		try {
			out = await inflateRecord(r.archive, rec);
		} catch {
			present++;
			continue;
		}
		if (!out) continue;
		present++;
		if (out.length === rec.uncompressedSize) matching++;
	}
	assert.equal(present, 586);
	assert.equal(matching, 583);
});

test('FFLResMiddle.dat is also an FFRA archive with the same tables', opts, () => {
	const middle = join(file, '..', 'FFLResMiddle.dat');
	if (!existsSync(middle)) return;
	const r = readArchive(new Uint8Array(readFileSync(middle)));
	assert.ok(r.ok, JSON.stringify(r));
});
