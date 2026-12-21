import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RANGES, buildFfsd, buildRcd, validateRcd } from '@ewanc26/mii';
import { defaultMii, getPath, hasField, randomMii, setPath } from './state.ts';
import { gridFor } from './grids.ts';
import { SECTIONS } from './sections.ts';
import { exportAs, importBytes } from './files.ts';

for (const gen of ['wii', 'wiiu'] as const) {
	test(`${gen}: a new Mii is valid and builds`, () => {
		const mii = defaultMii(gen);
		assert.deepEqual(validateRcd(mii), []);
		assert.ok((gen === 'wii' ? buildRcd(mii) : buildFfsd(mii)).length > 0);
	});

	test(`${gen}: every editor slider and colour maps to a real field of the format or is greyed out`, () => {
		for (const s of SECTIONS) {
			for (const p of [...s.sliders.map((x) => x.path), s.colour?.path, s.grid?.path].filter(Boolean) as string[]) {
				const present = hasField(gen, p);
				assert.equal(present, p in RANGES[gen]);
				if (present) assert.notEqual(getPath(defaultMii(gen), p), undefined, `${gen} default for ${p}`);
				else assert.equal(getPath(defaultMii(gen), p), undefined, `${gen} must not default ${p}`);
			}
		}
	});
}

test('the Wii has no y-scale, wrinkles or makeup controls; the Wii U has no facial-feature control', () => {
	for (const p of ['eyes.yScale', 'eyebrows.yScale', 'mouth.yScale', 'face.wrinkles', 'face.makeup']) {
		assert.equal(hasField('wii', p), false, p);
		assert.equal(hasField('wiiu', p), true, p);
	}
	assert.equal(hasField('wii', 'face.feature'), true);
	assert.equal(hasField('wiiu', 'face.feature'), false);
});

test('Wii U grids follow the editor table and cover every style once', () => {
	for (const part of ['face', 'hair', 'eyebrows', 'eyes', 'nose', 'mouth'] as const) {
		const g = gridFor(part, 'wiiu');
		assert.equal(g.editorOrder, true);
		const ids = g.pages.flat().map((c) => c.id);
		assert.equal(new Set(ids).size, ids.length);
		assert.equal(ids.length, RANGES.wiiu[`${part === 'face' ? 'face.shape' : part + '.style'}`].max + 1);
	}
});

test('Wii grids list exactly the Wii IDs, and say they are not in editor order', () => {
	const g = gridFor('eyes', 'wii');
	assert.equal(g.editorOrder, false);
	assert.deepEqual(g.pages.flat().map((c) => c.id), Array.from({ length: 48 }, (_, i) => i));
});

test('setPath creates missing objects and getPath reads them back', () => {
	const mii = defaultMii('wii');
	setPath(mii, 'eyes.yScale', 2);
	assert.equal(getPath(mii, 'eyes.yScale'), 2);
});

test('import reads both formats, drops identity, and reports bad CRCs instead of hiding them', () => {
	const mii = defaultMii('wiiu');
	const bytes = buildFfsd({ ...mii, identity: { creatorMac: new Uint8Array(6).fill(3) } });
	const ok = importBytes(bytes);
	assert.ok(ok.ok && ok.value.format === 'ffsd' && ok.value.mii.identity === undefined && ok.value.warnings.length === 0);
	bytes[0x5f] ^= 0xff;
	const bad = importBytes(bytes);
	assert.ok(bad.ok && bad.value.warnings.some((w) => w.code === 'crc'));
	const rcd = importBytes(buildRcd(defaultMii('wii')));
	assert.ok(rcd.ok && rcd.value.format === 'rcd');
});

test('import rejects the wrong size with a clear error and never throws', () => {
	for (const n of [0, 5, 73, 75, 95, 97, 750]) {
		const r = importBytes(new Uint8Array(n));
		assert.ok(!r.ok && r.errors[0].code === 'length');
	}
	assert.doesNotThrow(() => importBytes(Uint8Array.from({ length: 74 }, (_, i) => i * 7)));
});

test('export converts across generations and reports what is lost', () => {
	const u = defaultMii('wiiu');
	setPath(u, 'face.makeup', 4);
	const out = exportAs(u, 'rcd');
	assert.equal(out.bytes.length, 74);
	assert.ok(out.lossy.some((l) => l.path === 'face.makeup'));
	assert.equal(out.filename, 'Mii.rcd');
	const same = exportAs(u, 'ffsd');
	assert.equal(same.bytes.length, 96);
	assert.deepEqual(same.lossy, []);
});

test('filenames are made safe', () => {
	const m = defaultMii('wii');
	m.name = '../évil n!';
	assert.equal(exportAs(m, 'rcd').filename, 'évil_n.rcd');
});

test('random Miis are always valid and keep who the Mii is', () => {
	for (const gen of ['wii', 'wiiu'] as const) {
		const from = { ...defaultMii(gen), name: 'Ada', sex: 'female' as const };
		for (let i = 0; i < 300; i++) {
			const mii = randomMii(from);
			assert.equal(mii.name, 'Ada');
			assert.equal(mii.sex, 'female');
			for (const [p, r] of Object.entries(RANGES[gen])) {
				const v = getPath(mii, p) as number;
				assert.ok(v >= r.min && v <= r.max, `${gen} ${p}=${v}`);
			}
		}
	}
});
