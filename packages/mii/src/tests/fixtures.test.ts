import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildFfsd, buildRcd, parseFfsd, parseRcd } from '../index.js';

// The maintainer's own Miis (contain real creator/system IDs): never committed,
// tests are skipped when the folder is absent.
const dir = process.env.MII_FIXTURES ?? '/Users/ewan/Documents/Mii';
const have = existsSync(join(dir, 'Ewan.rcd')) && existsSync(join(dir, 'Ewan.ffsd'));
const opts = { skip: have ? false : 'local Mii fixtures not found' };

test('Ewan.rcd parses strictly and rebuilds byte-identically', opts, () => {
	const bytes = new Uint8Array(readFileSync(join(dir, 'Ewan.rcd')));
	const r = parseRcd(bytes);
	assert.ok(r.ok, JSON.stringify(r));
	assert.deepEqual(buildRcd(r.value), bytes);
});

test('Ewan.ffsd parses strictly (CRC included) and rebuilds byte-identically', opts, () => {
	const bytes = new Uint8Array(readFileSync(join(dir, 'Ewan.ffsd')));
	const r = parseFfsd(bytes);
	assert.ok(r.ok, JSON.stringify(r));
	assert.deepEqual(buildFfsd(r.value), bytes);
});

test('Ewan.rcd and Ewan.ffsd describe the same person', opts, () => {
	const a = parseRcd(new Uint8Array(readFileSync(join(dir, 'Ewan.rcd'))));
	const b = parseFfsd(new Uint8Array(readFileSync(join(dir, 'Ewan.ffsd'))));
	assert.ok(a.ok && b.ok);
	const same = ['name', 'creatorName', 'sex', 'height', 'weight', 'favouriteColour', 'favourite'] as const;
	for (const k of same) assert.deepEqual(a.value[k], b.value[k], k);
	assert.deepEqual(a.value.birthday, b.value.birthday);
	for (const p of ['hair', 'eyes', 'eyebrows', 'nose'] as const) {
		assert.equal(a.value[p].style, b.value[p].style, `${p}.style`);
	}
	assert.equal(a.value.mouth.style, b.value.mouth.style);
	assert.equal(a.value.face.shape, b.value.face.shape);
});
