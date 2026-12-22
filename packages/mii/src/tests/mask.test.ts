import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EYEBROW_REST, EYE_REST } from '../data/mask-layout.js';
import { RANGES } from '../index.js';
import { composeMask, maskQuads, readArchive, type MaskPart } from '../render/index.js';
import { randomMii, rng } from './random.js';

const base = () => {
	const mii = randomMii('wiiu', rng(11));
	Object.assign(mii.eyes, { style: 7, scale: 3, yScale: 3, rotation: 4, xSpacing: 4, yPosition: 9 });
	Object.assign(mii.eyebrows, { style: 4, scale: 3, yScale: 3, rotation: 6, xSpacing: 4, yPosition: 9 });
	Object.assign(mii.mouth, { style: 0, scale: 3, yScale: 3, yPosition: 12 });
	Object.assign(mii.facialHair, { mustache: 1, scale: 4, yPosition: 10 });
	Object.assign(mii.mole, { enabled: true, scale: 4, xPosition: 8, yPosition: 15 });
	return mii;
};
const of = (mii: ReturnType<typeof base>, part: MaskPart) => maskQuads(mii).filter((q) => q.part === part);
const near = (actual: number, expected: number, within: number, what: string) =>
	assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} is not within ${within} of ${expected}`);

test('features are drawn mole, eyes, eyebrows, mouth, mustache, bottom first', () => {
	assert.deepEqual([...new Set(maskQuads(base()).map((q) => q.part))], ['mole', 'eyes', 'eyebrows', 'mouth', 'mustache']);
});

test('every eye and eyebrow style has a resting angle', () => {
	assert.equal(EYE_REST.length, RANGES.wiiu['eyes.style'].max + 1);
	assert.equal(EYEBROW_REST.length, RANGES.wiiu['eyebrows.style'].max + 1);
});

test('positions agree with centres measured on reference masks, in 1/64ths', () => {
	const mii = base();
	near(of(mii, 'eyes')[1].centre[0], (185.79 / 512) * 64, 0.06, 'eye x');
	near(of(mii, 'eyes')[1].centre[1], (225.09 / 512) * 64, 0.06, 'eye y');
	near(of(mii, 'mouth')[0].centre[1], (337.46 / 512) * 64, 0.06, 'mouth y');
	near(of(mii, 'mole')[0].centre[0], 32, 0.01, 'mole x');
});

test('turning an eye keeps its inner edge still, and the pair stays mirrored', () => {
	const hinge = (rotation: number) => {
		const mii = base();
		mii.eyes.rotation = rotation;
		// The left of the picture is drawn last, so it is on top where the eyes overlap.
		const [right, left] = of(mii, 'eyes');
		assert.ok(left.centre[0] < right.centre[0]);
		near(left.centre[0] + right.centre[0], 64, 1e-9, 'mirror');
		assert.equal(left.centre[1], right.centre[1]);
		return [left.centre[0] + left.across[0] / 2, left.centre[1] + left.across[1] / 2];
	};
	const [x, y] = hinge(4);
	for (const rotation of [0, 2, 7]) {
		const [x2, y2] = hinge(rotation);
		near(x2, x, 1e-9, 'hinge x');
		near(y2, y, 1e-9, 'hinge y');
	}
});

test('parts with no texture are left out', () => {
	const mii = base();
	mii.facialHair.mustache = 0;
	mii.mole.enabled = false;
	assert.deepEqual([...new Set(maskQuads(mii).map((q) => q.part))], ['eyes', 'eyebrows', 'mouth']);
});

const archivePath = process.env.MII_FFLRES_FILE ?? '/Users/ewan/Documents/Mii-assets/FFLResHigh.dat';
test('composeMask draws a symmetric mask from a real face library', { skip: !existsSync(archivePath) && 'no local face library' }, async () => {
	const read = readArchive(new Uint8Array(readFileSync(archivePath)));
	assert.ok(read.ok);
	const size = 256;
	const { rgba } = await composeMask(read.archive, base(), size);
	const alpha = (x: number, y: number) => rgba[(y * size + x) * 4 + 3];
	let inked = 0;
	let uneven = 0;
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size / 2; x++) {
			if (alpha(x, y) > 0) inked++;
			// The mouth is drawn whole, so only the eyes and eyebrows above it must mirror.
			if (y < size * 0.55 && Math.abs(alpha(x, y) - alpha(size - 1 - x, y)) > 8) uneven++;
		}
	}
	assert.ok(inked > 1000, `${inked} pixels`);
	assert.equal(uneven, 0);
});
