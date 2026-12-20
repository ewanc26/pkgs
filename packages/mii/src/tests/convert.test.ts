import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convert, convertModel, parseFfsd, parseRcd, buildFfsd, stripIdentity } from '../index.js';
import { randomMii, rng } from './random.js';

test('Wii -> Wii U -> Wii round-trips every Wii field', () => {
	const next = rng(11);
	for (let i = 0; i < 300; i++) {
		const wii = randomMii('wii', next);
		wii.face.feature = 0; // see the lossy test below
		const up = convert(wii, 'wiiu');
		assert.deepEqual(up.lossy, []);
		const parsedUp = parseFfsd(up.bytes);
		assert.ok(parsedUp.ok, JSON.stringify(parsedUp));
		const back = convert(parsedUp.value, 'wii');
		assert.deepEqual(back.lossy.map((l) => l.path), ['identity']);
		const parsedBack = parseRcd(back.bytes);
		assert.ok(parsedBack.ok);
		const { identity: _i, unknown: _u, ...rest } = parsedBack.value;
		assert.deepEqual(rest, wii);
	}
});

test('the conversion states its unverified assumptions', () => {
	const r = convert(randomMii('wii', rng(2)), 'wiiu');
	assert.ok(r.assumptions.length > 0);
});

test('a non-zero Wii facial feature is reported as lossy going up', () => {
	const wii = randomMii('wii', rng(3));
	wii.face.feature = 5;
	const r = convert(wii, 'wiiu');
	assert.ok(r.lossy.some((l) => l.path === 'face.feature' && l.from === 5));
});

test('Wii U -> Wii reports every part, range or field the Wii lacks', () => {
	const u = randomMii('wiiu', rng(4), 'max');
	const { lossy, mii } = convertModel(u, 'wii');
	const paths = new Set(lossy.map((l) => l.path));
	for (const p of ['face.shape', 'hair.style', 'eyes.style', 'nose.style', 'mouth.style', 'mouth.colour', 'facialHair.mustache', 'facialHair.beard', 'face.wrinkles', 'face.makeup', 'eyes.yScale', 'eyebrows.yScale', 'mouth.yScale']) {
		assert.ok(paths.has(p), `${p} should be reported`);
	}
	assert.equal(mii.generation, 'wii');
	assert.equal(mii.face.wrinkles, undefined);
	// Everything left must be a valid Wii value, so the build succeeds.
	assert.ok(convert(u, 'wii').bytes.length === 0x4a);
});

test('Wii U-only fields are absent after conversion to Wii, not defaulted', () => {
	const { mii } = convertModel(randomMii('wiiu', rng(5)), 'wii');
	assert.equal(mii.eyes.yScale, undefined);
	assert.equal(mii.mouth.yScale, undefined);
	assert.equal(mii.face.makeup, undefined);
});

test('stripIdentity removes IDs, MAC and uninterpreted bits', () => {
	const parsed = parseFfsd(buildFfsd({ ...randomMii('wiiu', rng(9)), identity: { creatorMac: new Uint8Array(6).fill(7) } }));
	assert.ok(parsed.ok && parsed.value.identity?.creatorMac);
	const stripped = stripIdentity(parsed.value);
	assert.equal(stripped.identity, undefined);
});
