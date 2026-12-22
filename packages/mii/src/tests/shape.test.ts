import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inflateRecord, parseShape, readArchive, type Archive } from '../render/index.js';

/** A shape record laid out by hand: our own synthetic data, nothing from any archive. */
function build(o: { positions: number[][]; uvs?: number[][]; indices: number[]; attribute3?: boolean }): Uint8Array {
	const n = o.positions.length;
	const sizes = [n * 16, n * 4, o.uvs ? n * 8 : 0, o.attribute3 ? n * 4 : 0, 4, o.indices.length];
	const offsets: number[] = [];
	let at = 0x48;
	for (const [i, size] of [sizes[0], sizes[1], sizes[2], sizes[3], sizes[4], o.indices.length * 2].entries()) {
		offsets[i] = at;
		at += size;
	}
	const out = new Uint8Array(at);
	const v = new DataView(out.buffer);
	offsets.forEach((x, i) => v.setUint32(i * 4, x));
	sizes.forEach((x, i) => v.setUint32(24 + i * 4, x));
	const min = [0, 1, 2].map((c) => Math.min(...o.positions.map((p) => p[c])));
	const max = [0, 1, 2].map((c) => Math.max(...o.positions.map((p) => p[c])));
	[...min, ...max].forEach((x, i) => v.setFloat32(0x30 + i * 4, x));
	o.positions.forEach((p, k) => p.forEach((x, c) => v.setFloat32(offsets[0] + k * 16 + c * 4, x)));
	// Normal (0, 0, 1) as 10-10-10-2: z = 511.
	for (let k = 0; k < n; k++) v.setUint32(offsets[1] + k * 4, 511 << 20);
	o.uvs?.forEach((uv, k) => uv.forEach((x, c) => v.setFloat32(offsets[2] + k * 8 + c * 4, x)));
	out.set([255, 255, 0, 255], offsets[4]);
	o.indices.forEach((x, i) => v.setUint16(offsets[5] + i * 2, x));
	return out;
}

const triangle = { positions: [[0, 0, 0], [1, 0, 0], [0, 2, 0]], uvs: [[0, 0], [1, 0], [0, 1]], indices: [0, 1, 2] };

test('parseShape reads positions, normals, uvs, colour, indices and bounds', () => {
	const r = parseShape(build(triangle));
	assert.ok(r.ok);
	assert.equal(r.shape.vertexCount, 3);
	assert.deepEqual([...r.shape.positions], [0, 0, 0, 1, 0, 0, 0, 2, 0]);
	assert.deepEqual([...r.shape.indices], [0, 1, 2]);
	assert.deepEqual([...r.shape.uvs!], [0, 0, 1, 0, 0, 1]);
	assert.deepEqual([...r.shape.colours], [255, 255, 0, 255, 255, 255, 0, 255, 255, 255, 0, 255], 'one stored value is expanded per vertex');
	assert.deepEqual(r.shape.bounds, [0, 0, 0, 1, 2, 0]);
	for (let v = 0; v < 3; v++) assert.deepEqual([...r.shape.normals.subarray(v * 3, v * 3 + 3)], [0, 0, 1]);
});

test('parseShape: uvs and attribute 3 are optional', () => {
	const r = parseShape(build({ positions: triangle.positions, indices: [0, 1, 2], attribute3: true }));
	assert.ok(r.ok);
	assert.equal(r.shape.uvs, undefined);
	assert.equal(r.shape.attribute3?.length, 12);
});

test('parseShape rejects bad records with a message instead of throwing', () => {
	assert.equal(parseShape(new Uint8Array(10)).ok, false);
	assert.equal(parseShape(build({ ...triangle, indices: [0, 1, 3] })).ok, false, 'index past the last vertex');
	assert.equal(parseShape(build({ ...triangle, indices: [0, 1] })).ok, false, 'index count not a multiple of 3');
	const empty = new Uint8Array(0x90);
	assert.equal(parseShape(empty).ok, false);
});

test('parseShape never throws on truncated or corrupted records', () => {
	const good = build(triangle);
	for (let n = 0; n <= good.length; n++) parseShape(good.subarray(0, n));
	let seed = 7;
	for (let round = 0; round < 500; round++) {
		const bytes = good.slice();
		for (let k = 0; k < 4; k++) {
			seed = (seed * 1103515245 + 12345) >>> 0;
			bytes[seed % bytes.length] = (seed >>> 8) & 255;
		}
		parseShape(bytes);
	}
});

const dir = process.env.MII_FFLRES ?? '/Users/ewan/Documents/Mii-assets';
const opts = { skip: !existsSync(`${dir}/FFLResHigh.dat`) && 'local FFLRes archives not present' };

async function everyShape(archive: Archive) {
	const out: Array<{ index: number; bytes: Uint8Array }> = [];
	for (const [index, rec] of archive.shapes.entries()) {
		if (rec.compressedSize === 0) continue;
		try {
			const bytes = await inflateRecord(archive, rec);
			if (bytes) out.push({ index, bytes });
		} catch {
			// records 0, 1 and 2 are not zlib streams (docs/ffra.md)
		}
	}
	return out;
}

test('every readable shape in FFLResHigh parses, and its positions fill the stored bounding box', opts, async () => {
	const r = readArchive(new Uint8Array(readFileSync(`${dir}/FFLResHigh.dat`)));
	assert.ok(r.ok);
	const shapes = await everyShape(r.archive);
	assert.equal(shapes.length, 583);
	let parsed = 0;
	let empty = 0;
	let triangles = 0;
	for (const { index, bytes } of shapes) {
		const p = parseShape(bytes);
		if (!p.ok) {
			assert.equal(p.error, 'shape has no vertices', `shape ${index}: ${p.error}`);
			empty++;
			continue;
		}
		parsed++;
		triangles += p.shape.indices.length / 3;
		const lo = [Infinity, Infinity, Infinity];
		const hi = [-Infinity, -Infinity, -Infinity];
		for (let v = 0; v < p.shape.vertexCount; v++)
			for (let c = 0; c < 3; c++) {
				lo[c] = Math.min(lo[c], p.shape.positions[v * 3 + c]);
				hi[c] = Math.max(hi[c], p.shape.positions[v * 3 + c]);
			}
		[...lo, ...hi].forEach((x, i) => assert.ok(Math.abs(x - p.shape.bounds[i]) < 0.2, `shape ${index}: bounds ${i} ${x} vs ${p.shape.bounds[i]}`));
		let off = 0;
		for (let v = 0; v < p.shape.vertexCount; v++) off += Math.abs(Math.hypot(p.shape.normals[v * 3], p.shape.normals[v * 3 + 1], p.shape.normals[v * 3 + 2]) - 1);
		assert.ok(off / p.shape.vertexCount < 0.02, `shape ${index}: normals are not unit length`);
	}
	assert.equal(parsed + empty, 583);
	assert.ok(empty <= 2, `${empty} empty shapes`);
	assert.ok(triangles > 250000, `only ${triangles} triangles`);
});
