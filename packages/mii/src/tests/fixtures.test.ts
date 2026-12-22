import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildFfsd, buildRcd, parseFfsd, parseRcd, RANGES } from '../index.js';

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

test('Ewan.rcd and Ewan.ffsd describe the same person: every shared field, one known difference', opts, () => {
	const a = parseRcd(new Uint8Array(readFileSync(join(dir, 'Ewan.rcd'))));
	const b = parseFfsd(new Uint8Array(readFileSync(join(dir, 'Ewan.ffsd'))));
	assert.ok(a.ok && b.ok);
	for (const k of ['name', 'creatorName', 'sex', 'height', 'weight', 'favouriteColour', 'favourite'] as const) {
		assert.deepEqual(a.value[k], b.value[k], k);
	}
	assert.deepEqual(a.value.birthday, b.value.birthday);
	const get = (m: object, path: string) => path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], m);
	const differing: string[] = [];
	for (const path of Object.keys(RANGES.wii)) {
		if (!(path in RANGES.wiiu)) continue;
		if (get(a.value, path) !== get(b.value, path)) differing.push(`${path}: ${get(a.value, path)} vs ${get(b.value, path)}`);
	}
	// Evidence that palettes/IDs are not always numerically identical across the formats:
	// the facial-hair colour is 0 in the RCD and 3 in the FFSD for this Mii.
	assert.deepEqual(differing, ['facialHair.colour: 0 vs 3']);
});
