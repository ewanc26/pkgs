import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colourLayers, tintMask, type DecodedTexture } from '../render/index.js';

const texture = (bytesPerElement: 1 | 2 | 4, ...pixels: number[]): DecodedTexture => ({
	width: pixels.length / bytesPerElement,
	height: 1,
	bytesPerElement,
	pixels: Uint8Array.from(pixels),
	placeholder: false
});

test('colourLayers: alpha is coverage, each channel blends its colour over the base', () => {
	const eye = texture(4, 0, 255, 0, 255, /* sclera */ 0, 0, 255, 255, /* iris */ 0, 0, 0, 255, /* outline only */ 0, 0, 0, 0 /* outside */);
	const px = colourLayers(eye, { base: [0, 0, 0], green: [255, 255, 255], blue: [10, 20, 30] });
	assert.deepEqual([...px.subarray(0, 4)], [255, 255, 255, 255]);
	assert.deepEqual([...px.subarray(4, 8)], [10, 20, 30, 255]);
	assert.deepEqual([...px.subarray(8, 12)], [0, 0, 0, 255]);
	assert.equal(px[15], 0, 'uncovered pixels stay transparent');
});

test('colourLayers: a half-strength mask blends halfway, and unused layers are ignored', () => {
	const px = colourLayers(texture(4, 128, 255, 0, 255), { base: [0, 0, 0], red: [200, 100, 0] });
	assert.deepEqual([...px.subarray(0, 3)], [100, 50, 0], 'green is set in the texture but no green colour was given');
});

test('colourLayers rejects textures that are not four bytes per pixel', () => {
	assert.throws(() => colourLayers(texture(1, 1), { base: [0, 0, 0] }), RangeError);
});

test('tintMask uses the first byte of 1 and 2 byte textures and the alpha of 4 byte ones', () => {
	assert.deepEqual([...tintMask(texture(1, 7), [1, 2, 3])], [1, 2, 3, 7]);
	assert.deepEqual([...tintMask(texture(2, 9, 200), [1, 2, 3])], [1, 2, 3, 9]);
	assert.deepEqual([...tintMask(texture(4, 50, 60, 70, 80), [1, 2, 3])], [1, 2, 3, 80]);
});
