import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXPRESSIONS, maskQuads } from '../render/index.js';
import { randomMii, rng } from './random.js';

const mii = () => {
	const m = randomMii('wiiu', rng(3));
	Object.assign(m.eyes, { style: 2, rotation: 4 });
	Object.assign(m.eyebrows, { style: 4, rotation: 6 });
	m.mouth.style = 0;
	return m;
};
const angle = (q: { across: readonly [number, number] }) => Math.atan2(q.across[1], q.across[0]);
const parts = (m: ReturnType<typeof mii>, e: number, part: string) => maskQuads(m, e).filter((q) => q.part === part);

test('there are 19 expressions and the first is the Mii as made', () => {
	assert.equal(EXPRESSIONS.length, 19);
	assert.deepEqual(maskQuads(mii(), 0), maskQuads(mii()));
});

test('expressions swap in their own eyes and mouths', () => {
	assert.deepEqual(parts(mii(), 1, 'eyes').map((q) => q.texture), [195, 195]);
	assert.deepEqual(parts(mii(), 12, 'eyes').map((q) => q.texture), [137, 182]);
	assert.equal(parts(mii(), 6, 'mouth')[0].texture, 292);
});

test('anger turns eyes and eyebrows, but never past the setting’s range', () => {
	const calm = mii();
	assert.notEqual(angle(parts(calm, 2, 'eyes')[1]), angle(parts(calm, 0, 'eyes')[1]));
	const edge = mii();
	edge.eyes.rotation = 7;
	edge.eyebrows.rotation = 11;
	assert.equal(angle(parts(edge, 2, 'eyes')[1]), angle(parts(edge, 0, 'eyes')[1]));
	assert.equal(angle(parts(edge, 2, 'eyebrows')[1]), angle(parts(edge, 0, 'eyebrows')[1]));
});

test('surprise raises the eyebrows', () => {
	assert.ok(parts(mii(), 4, 'eyebrows')[0].centre[1] < parts(mii(), 0, 'eyebrows')[0].centre[1]);
});
