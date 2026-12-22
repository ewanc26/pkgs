import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LIGHT, MATERIALS } from '../data/lighting.js';
import { CAMERAS, drawHead, readArchive, SKIN_COLOURS } from '../render/index.js';
import { rasterise } from '../render/raster.js';
import { halvings, sample } from '../render/sample.js';
import { shade } from '../render/shade.js';
import { randomMii, rng } from './random.js';

const camera = { distance: 1, height: 0, spread: 1 };

test('two triangles sharing an edge cover each pixel exactly once', () => {
	const square = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
	const hits = new Uint8Array(64);
	rasterise(square, new Uint16Array([0, 1, 2, 0, 2, 3]), camera, 8, {}, (pixel) => hits[pixel]++);
	assert.ok(hits.every((n) => n === 1), hits.join());
});

test('triangles facing away are skipped unless both sides are wanted', () => {
	const triangle = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0]);
	const count = (indices: number[], bothSides: boolean) => {
		let n = 0;
		rasterise(triangle, new Uint16Array(indices), camera, 8, { bothSides }, () => n++);
		return n;
	};
	assert.ok(count([0, 1, 2], false) > 0);
	assert.equal(count([0, 2, 1], false), 0);
	assert.equal(count([0, 2, 1], true), count([0, 1, 2], true));
});

test('smaller copies average the image, and are mixed by how small it is drawn', () => {
	const levels = halvings({ width: 2, height: 2, channels: 1, pixels: new Uint8Array([0, 0, 255, 255]) }, 2);
	assert.equal(levels.length, 2);
	assert.equal(levels[1].pixels[0], 127.5);
	const out = [0];
	sample(levels, 0.25, 0.25, 1, out);
	assert.equal(out[0], 0);
	sample(levels, 0.25, 0.25, 2, out);
	assert.equal(out[0], 0.5);
	sample(levels, 0.25, 0.25, Math.SQRT2, out);
	assert.ok(Math.abs(out[0] - 0.25) < 1e-9);
	// Off the edge, the image is reflected.
	sample(levels, 0.25, 1.25, 1, out);
	assert.equal(out[0], 1);
});

test('surfaces are lit from the upper left, and never fall below the least light', () => {
	const lit = (normal: [number, number, number]) => {
		const colour = [0.5, 0.5, 0.5];
		shade(colour, MATERIALS.mask, normal, [0, 0, 1], [1, 1, 0, 0]);
		return colour[0];
	};
	assert.ok(Math.abs(Math.hypot(...LIGHT) - 1) < 1e-12);
	assert.ok(lit([-1, 0, 0]) > lit([1, 0, 0]));
	assert.ok(lit([0, 1, 0]) > lit([0, -1, 0]));
	assert.equal(lit([1, 0, 0]), lit([0, -1, 0]));
});

const archivePath = process.env.MII_FFLRES_FILE ?? '/Users/ewan/Documents/Mii-assets/FFLResHigh.dat';
const skip = !existsSync(archivePath) && 'no local face library';

test('drawHead: flat skin has the palette colour, and the light changes it', { skip }, async () => {
	const read = readArchive(new Uint8Array(readFileSync(archivePath)));
	assert.ok(read.ok);
	const mii = randomMii('wiiu', rng(3));
	Object.assign(mii.face, { shape: 0, skin: 0, wrinkles: 0, makeup: 0 });
	Object.assign(mii.hair, { style: 30, flip: false });
	Object.assign(mii.eyebrows, { style: 23 });
	mii.glasses.style = 0;
	mii.mole.enabled = false;
	const at = async (light: boolean, x: number, y: number) => {
		const { width, rgba } = await drawHead(read.archive, mii, { size: 256, light, camera: CAMERAS.face });
		return [...rgba.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];
	};
	const skin = [...Buffer.from(SKIN_COLOURS[0].slice(1), 'hex'), 255];
	assert.deepEqual(await at(false, 128, 60), skin);
	assert.notDeepEqual(await at(true, 128, 60), skin);
	assert.deepEqual(await at(true, 2, 2), [0, 0, 0, 0]);
});

test('drawHead: turning shows the back of the head, and a full turn comes back round', { skip }, async () => {
	const read = readArchive(new Uint8Array(readFileSync(archivePath)));
	assert.ok(read.ok);
	const mii = randomMii('wiiu', rng(3));
	Object.assign(mii.hair, { style: 33, flip: false });
	Object.assign(mii.face, { skin: 0, wrinkles: 0, makeup: 0 });
	const skin = parseInt(SKIN_COLOURS[0].slice(1), 16);
	const skinPixels = async (yaw: number) => {
		const { rgba } = await drawHead(read.archive, mii, { size: 128, light: false, turn: { yaw } });
		let n = 0;
		for (let i = 0; i < rgba.length; i += 4) if (((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]) === skin && rgba[i + 3] === 255) n++;
		return n;
	};
	const front = await skinPixels(0);
	assert.ok(front > 500, `${front}`);
	assert.ok((await skinPixels(180)) < front / 2);
	assert.ok(Math.abs((await skinPixels(360)) - front) <= 2);
});
