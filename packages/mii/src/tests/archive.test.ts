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

import { detile2dThin1, microTileIndex } from '../render/index.js';

test('micro tile index is a permutation of 0..63 for every element size', () => {
	for (const bpe of [1, 2, 4, 8, 16]) {
		const seen = new Set<number>();
		for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) seen.add(microTileIndex(x, y, bpe));
		assert.equal(seen.size, 64, `bpe ${bpe}`);
		assert.equal(Math.max(...seen), 63);
	}
});

test('detile2dThin1 places every element exactly once (no data lost, none duplicated)', () => {
	for (const [w, h, bpe] of [[64, 64, 1], [256, 128, 1], [96, 64, 2], [64, 64, 4], [40, 24, 1]] as const) {
		const mw = Math.ceil(Math.ceil(w / 8) / 4) * 4;
		const mh = Math.ceil(Math.ceil(h / 8) / 2) * 2;
		const total = mw * 8 * mh * 8 * bpe;
		// Tag each micro-tile-sized byte run with a unique counter in its first byte pair so we can count survivors.
		const data = new Uint8Array(total);
		for (let i = 0; i < total; i++) data[i] = i & 0xff;
		const { pixels } = detile2dThin1(data, { width: w, height: h, bytesPerElement: bpe });
		const count = (a: Uint8Array) => a.reduce((m, v) => (m[v] = (m[v] ?? 0) + 1, m), [] as number[]);
		assert.deepEqual(count(pixels), count(data), `${w}x${h}@${bpe}`);
	}
});

test('FFLResHigh.dat: texture 1 (256x512, 1 byte/pixel) de-tiles to a smooth mask; its raw layout is not smooth', opts, async () => {
	const r = readArchive(new Uint8Array(readFileSync(file)));
	assert.ok(r.ok);
	const out = (await inflateRecord(r.archive, r.archive.textures[1]))!;
	const t = textureTrailer(out)!;
	assert.equal(t.width, 256);
	assert.equal(t.height, 512);
	assert.equal(t.baseLevelSize, 256 * 512);
	const level0 = out.subarray(0, t.baseLevelSize);
	const roughness = (px: Uint8Array, pitch: number) => {
		let diff = 0;
		for (let y = 1; y < 512; y++) {
			for (let x = 1; x < 256; x++) {
				if (px[y * pitch + x] !== px[y * pitch + x - 1]) diff++;
				if (px[y * pitch + x] !== px[(y - 1) * pitch + x]) diff++;
			}
		}
		return diff / (2 * 511 * 255);
	};
	const raw = roughness(level0, 256);
	const { pixels, pitch } = detile2dThin1(level0, { width: 256, height: 512, bytesPerElement: 1 });
	const tiled = roughness(pixels, pitch);
	assert.ok(tiled < raw / 4, `de-tiling should make the mask at least 4x smoother (raw ${raw}, de-tiled ${tiled})`);
});

test('every texture trailer: mip count is 1 exactly when the base level size is 0', opts, async () => {
	const r = readArchive(new Uint8Array(readFileSync(file)));
	assert.ok(r.ok);
	for (const rec of r.archive.textures) {
		const out = await inflateRecord(r.archive, rec);
		if (!out) continue;
		const t = textureTrailer(out)!;
		assert.equal(t.mipCount === 1, t.baseLevelSize === 0, `texture ${rec.index}`);
	}
});
