import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FACES } from '../data/head-layout.js';
import { RANGES } from '../index.js';
import { buildHead, composeFace, headParts, readArchive, SKIN_COLOURS, type HeadPartName } from '../render/index.js';
import { randomMii, rng } from './random.js';

const base = () => {
	const mii = randomMii('wiiu', rng(3));
	Object.assign(mii.face, { shape: 0, skin: 0, wrinkles: 0, makeup: 0 });
	Object.assign(mii.hair, { style: 33, flip: false });
	Object.assign(mii.nose, { style: 1, scale: 4, yPosition: 9 });
	Object.assign(mii.glasses, { style: 1, scale: 4, yPosition: 10 });
	mii.facialHair.beard = 1;
	return mii;
};
const part = (mii: ReturnType<typeof base>, name: HeadPartName) => {
	const found = headParts(mii).find((p) => p.name === name);
	assert.ok(found, name);
	return found;
};
const near = (actual: readonly number[], expected: number[]) =>
	actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-9, `${actual} is not ${expected}`));

test('parts land where the reference meshes were measured', () => {
	const mii = base();
	near(part(mii, 'nose').scale, [1.1, 1.1, 1.1]);
	near(part(mii, 'nose').translate, [0, 23, 26]);
	near(part(mii, 'glasses').scale, [1, 1, 1]);
	near(part(mii, 'glasses').translate, [0, 31, 28]);
	mii.face.shape = 11;
	near(part(mii, 'nose').translate, [0, 26, 26]);
	near(part(mii, 'hair').translate, [0, 3, 0]);
	near(part(mii, 'beard').translate, [0, -5.41, 2.48]);
	assert.equal(part(mii, 'face').shape, 282);
	assert.equal(part(mii, 'mask').shape, 295);
});

test('there is a layout for every face shape', () => assert.equal(FACES.length, RANGES.wiiu['face.shape'].max + 1));

test('painted beards and absent glasses have no mesh', () => {
	const mii = base();
	mii.facialHair.beard = 4;
	mii.glasses.style = 0;
	const names = headParts(mii).map((p) => p.name);
	assert.ok(!names.includes('beard') && !names.includes('glasses'));
});

const archivePath = process.env.MII_FFLRES_FILE ?? '/Users/ewan/Documents/Mii-assets/FFLResHigh.dat';
const skip = !existsSync(archivePath) && 'no local face library';
const library = () => {
	const read = readArchive(new Uint8Array(readFileSync(archivePath)));
	assert.ok(read.ok);
	return read.archive;
};

test('every hairstyle and face shape builds, and flipping mirrors the hair', { skip }, async () => {
	const archive = library();
	const mii = base();
	for (let style = 0; style <= RANGES.wiiu['hair.style'].max; style++) {
		mii.hair.style = style;
		mii.face.shape = style % 12;
		const names = (await buildHead(archive, mii)).map((m) => m.name);
		// Style 30 is bald.
		assert.equal(names.includes('hair'), style !== 30, `hair ${style}`);
		assert.ok(names.includes('face') && names.includes('mask') && names.includes('nose'));
	}
	const hair = async (flip: boolean) => {
		mii.hair.flip = flip;
		mii.hair.style = 33;
		const mesh = (await buildHead(archive, mii)).find((m) => m.name === 'hair');
		assert.ok(mesh);
		return mesh;
	};
	const [plain, flipped] = [await hair(false), await hair(true)];
	assert.ok(plain.positions.every((v, i) => Math.abs(v * (i % 3 ? 1 : -1) - flipped.positions[i]) < 1e-6));
	assert.deepEqual([flipped.indices[1], flipped.indices[2]], [plain.indices[2], plain.indices[1]]);
});

test('composeFace: plain skin needs no texture, and wrinkles darken the skin', { skip }, async () => {
	const archive = library();
	const mii = base();
	assert.equal(await composeFace(archive, mii), undefined);
	mii.face.wrinkles = 5;
	const image = await composeFace(archive, mii);
	assert.ok(image);
	assert.deepEqual([...image.rgba.slice(0, 4)], [...Buffer.from(SKIN_COLOURS[0].slice(1), 'hex'), 255]);
	// Read off the reference at this point.
	const at = (266 * image.width + 130) * 4;
	[212, 176, 144].forEach((v, c) => assert.ok(Math.abs(image.rgba[at + c] - v) <= 1));
});
