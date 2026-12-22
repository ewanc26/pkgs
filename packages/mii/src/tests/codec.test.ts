import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFfsd, buildRcd, FFSD_SIZE, parseFfsd, parseRcd, RCD_SIZE, validateRcd, EDITOR_ORDER_WIIU, RANGES } from '../index.js';
import { randomMii, rng } from './random.js';

const formats = [
	{ name: 'rcd', gen: 'wii' as const, size: RCD_SIZE, parse: parseRcd, build: buildRcd },
	{ name: 'ffsd', gen: 'wiiu' as const, size: FFSD_SIZE, parse: parseFfsd, build: buildFfsd }
];

for (const f of formats) {
	test(`${f.name}: random valid Miis build -> parse -> equal, and bytes are stable`, () => {
		const next = rng(7);
		for (let i = 0; i < 500; i++) {
			const mii = randomMii(f.gen, next);
			const bytes = f.build(mii);
			assert.equal(bytes.length, f.size);
			const parsed = f.parse(bytes);
			assert.ok(parsed.ok, JSON.stringify(parsed));
			const { identity: _i, unknown: _u, ...rest } = parsed.value;
			assert.deepEqual(rest, mii);
			assert.deepEqual(f.build(parsed.value), bytes);
		}
	});

	test(`${f.name}: every field at its minimum and its maximum`, () => {
		for (const mode of ['min', 'max'] as const) {
			const mii = randomMii(f.gen, rng(1), mode);
			const parsed = f.parse(f.build(mii));
			assert.ok(parsed.ok, JSON.stringify(parsed));
			for (const path of Object.keys(RANGES[f.gen])) {
				const get = (m: object) => path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], m);
				assert.equal(get(parsed.value), get(mii), `${f.name} ${mode} ${path}`);
			}
		}
	});

	test(`${f.name}: wrong lengths are structured errors in both modes`, () => {
		for (const strict of [true, false]) {
			for (const len of [0, 1, f.size - 1, f.size + 1]) {
				const r = f.parse(new Uint8Array(len), { strict });
				assert.equal(r.ok, false);
				if (!r.ok) assert.equal(r.errors[0].code, 'length');
			}
		}
	});

	test(`${f.name}: fuzzed buffers never throw and never read out of bounds`, () => {
		const next = rng(99);
		const good = f.build(randomMii(f.gen, next));
		for (let i = 0; i < 3000; i++) {
			const buf = Uint8Array.from(good);
			const flips = 1 + Math.floor(next() * 6);
			for (let k = 0; k < flips; k++) buf[Math.floor(next() * buf.length)] = Math.floor(next() * 256);
			const cut = next() < 0.2 ? buf.subarray(0, Math.floor(next() * buf.length)) : buf;
			for (const strict of [true, false]) {
				const r = f.parse(cut, { strict });
				assert.equal(typeof r.ok, 'boolean');
			}
		}
		for (let i = 0; i < 2000; i++) {
			const buf = new Uint8Array(f.size);
			for (let k = 0; k < buf.length; k++) buf[k] = Math.floor(next() * 256);
			f.parse(buf);
			f.parse(buf, { strict: false });
		}
	});
}

test('ffsd: a bad CRC is an error in strict mode and a warning in lenient mode', () => {
	const bytes = buildFfsd(randomMii('wiiu', rng(3)));
	bytes[0x5f] ^= 0xff;
	const strict = parseFfsd(bytes);
	assert.ok(!strict.ok && strict.errors.some((e) => e.code === 'crc'));
	const lenient = parseFfsd(bytes, { strict: false });
	assert.ok(lenient.ok && lenient.warnings.some((w) => w.code === 'crc'));
});

test('ffsd: any change to the first 0x5E bytes is caught by the CRC', () => {
	const bytes = buildFfsd(randomMii('wiiu', rng(4)));
	for (let i = 0; i < 0x5e; i++) {
		const copy = Uint8Array.from(bytes);
		copy[i] ^= 0x01;
		const r = parseFfsd(copy);
		assert.ok(!r.ok && r.errors.some((e) => e.code === 'crc'), `byte ${i}`);
	}
});

test('invalid style IDs and ranges are reported per field', () => {
	const mii = randomMii('wii', rng(5));
	mii.eyes.style = 99;
	const issues = validateRcd(mii);
	assert.ok(issues.some((i) => i.path === 'eyes.style' && i.code === 'style'));
	assert.throws(() => buildRcd(mii), RangeError);
});

test('Wii U style IDs outside the editor tables are rejected', () => {
	const mii = randomMii('wiiu', rng(6));
	mii.hair.style = 0x84;
	const r = parseFfsd(buildFfsdUnchecked(mii));
	assert.ok(!r.ok && r.errors.some((e) => e.path === 'hair.style'));
});

function buildFfsdUnchecked(mii: ReturnType<typeof randomMii>): Uint8Array {
	const ok = { ...mii, hair: { ...mii.hair, style: 0x83 } };
	const bytes = buildFfsd(ok);
	bytes[0x32] = 0x84; // hair style byte
	const crc = crcOf(bytes);
	bytes[0x5e] = crc >> 8;
	bytes[0x5f] = crc & 0xff;
	return bytes;
}
import { crc16 as crcOf } from '../index.js';

test('editor tables cover every ID of the documented range exactly once', () => {
	const expect = { face: 12, hair: 132, eyebrows: 24, eyes: 60, nose: 18, mouth: 36 } as const;
	for (const [part, count] of Object.entries(expect)) {
		const ids = EDITOR_ORDER_WIIU[part as keyof typeof expect].flat();
		assert.equal(ids.length, count, part);
		assert.equal(new Set(ids).size, count, `${part} has duplicates`);
		assert.equal(Math.max(...ids), count - 1, `${part} is not contiguous`);
		assert.equal(Math.min(...ids), 0);
	}
});

test('built files are ordinary Miis: not special, not foreign, not marked for deletion', () => {
	const now = new Date(Date.UTC(2026, 11, 20));
	const rcd = buildRcd(randomMii('wii', rng(1)), { now });
	assert.equal(rcd[0x18] >> 5, 0b100, 'Wii Mii ID flag bits');
	const units = ((rcd[0x18] & 0x1f) * 2 ** 24) + (rcd[0x19] << 16) + (rcd[0x1a] << 8) + rcd[0x1b];
	assert.equal(units, Math.floor((now.getTime() / 1000 - Date.UTC(2006, 0, 1) / 1000) / 4));

	const ffsd = buildFfsd(randomMii('wiiu', rng(1)), { now });
	const id = (ffsd[0xc] * 2 ** 24) + (ffsd[0xd] << 16) + (ffsd[0xe] << 8) + ffsd[0xf];
	assert.ok(id >= 2 ** 31, 'bit 31 set = not special');
	assert.equal(Math.floor(id / 2 ** 28), 0b1000, 'bits 31-28: normal, not DSi, not temporary');
	assert.equal(id % 2 ** 28, Math.floor((now.getTime() / 1000 - Date.UTC(2010, 0, 1) / 1000) / 2));
	assert.equal(ffsd[0x30] & 1, 0, 'sharing off, so the Mii is valid');
	assert.equal((ffsd[0x03] >> 4) & 7, 4, 'origin device Wii U');
	assert.ok(parseFfsd(ffsd).ok && parseRcd(rcd).ok);
});

test('an existing Mii ID is never replaced', () => {
	const mii = { ...randomMii('wii', rng(2)), identity: { miiId: new Uint8Array([0, 0, 0, 7]) } };
	assert.deepEqual([...buildRcd(mii).slice(0x18, 0x1c)], [0, 0, 0, 7]);
});
