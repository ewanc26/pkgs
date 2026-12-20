import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromRecord, get, getCurrent, list, publish, remove, setCurrent, toRecord, update, type Transport } from '../index.js';
import { randomMii, rng } from './random.js';

const identity = { miiId: new Uint8Array([1, 2, 3, 4]), systemId: new Uint8Array(4).fill(9), creatorMac: new Uint8Array(6).fill(5) };

for (const gen of ['wii', 'wiiu'] as const) {
	test(`${gen}: toRecord -> fromRecord round-trips every field`, () => {
		const next = rng(21);
		for (let i = 0; i < 200; i++) {
			const mii = randomMii(gen, next);
			const back = fromRecord(JSON.parse(JSON.stringify(toRecord(mii))));
			assert.ok(back.ok, JSON.stringify(back));
			assert.deepEqual(back.value, mii);
		}
	});

	test(`${gen}: identity is absent unless the caller opts in`, () => {
		const mii = { ...randomMii(gen, rng(1)), identity };
		const plain = toRecord(mii) as Record<string, unknown>;
		assert.equal('identity' in plain, false);
		assert.equal(JSON.stringify(plain).includes('creatorMac'), false);
		assert.equal((plain.source as Record<string, unknown>).bytes, undefined);
		const opted = toRecord(mii, { includeIdentity: true }) as Record<string, unknown>;
		assert.ok(opted.identity);
	});
}

test('unknown style IDs for the declared generation are rejected on read', () => {
	const rec = JSON.parse(JSON.stringify(toRecord(randomMii('wii', rng(3))))) as Record<string, any>;
	rec.eyes.style = 50; // valid on the Wii U (max 59), not on the Wii (max 47)
	const r = fromRecord(rec);
	assert.ok(!r.ok && r.errors.some((e) => e.path === 'eyes.style'));
});

test('records that break the lexicon are rejected on read, and never throw', () => {
	const rec = JSON.parse(JSON.stringify(toRecord(randomMii('wiiu', rng(4))))) as Record<string, any>;
	for (const bad of [null, 5, {}, { ...rec, name: 'x'.repeat(50) }, { ...rec, height: 999 }, { ...rec, createdAt: 'yesterday' }, { ...rec, generation: 5 }]) {
		const r = fromRecord(bad);
		assert.equal(r.ok, false);
	}
});

test('an invalid Mii cannot be turned into a record', () => {
	const mii = randomMii('wii', rng(5));
	mii.hair.style = 100;
	assert.throws(() => toRecord(mii), RangeError);
});

/** An in-memory PDS good enough for the helpers. */
function fakePds(): Transport & { store: Map<string, any> } {
	const store = new Map<string, any>();
	let n = 0;
	const did = 'did:plc:testtesttesttesttesttest';
	return {
		did,
		store,
		async uploadBlob(bytes, mimeType) {
			return { $type: 'blob', ref: { $link: 'bafkreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, mimeType, size: bytes.length };
		},
		async call(method, p: any) {
			const key = (c: string, k: string) => `at://${did}/${c}/${k}`;
			if (method === 'putRecord') {
				const uri = key(p.collection, p.rkey);
				const cid = `cid${++n}`;
				store.set(uri, { uri, cid, value: p.record });
				return { uri, cid };
			}
			if (method === 'getRecord') {
				const e = store.get(key(p.collection, p.rkey));
				if (!e) throw new Error('RecordNotFound');
				return e;
			}
			if (method === 'deleteRecord') {
				store.delete(key(p.collection, p.rkey));
				return {};
			}
			if (method === 'listRecords') {
				const records = [...store.values()].filter((e) => e.uri.includes(`/${p.collection}/`));
				return { records };
			}
			throw new Error(`unexpected ${method}`);
		}
	};
}

test('publish, list, get, update, setCurrent and remove against a fake PDS', async () => {
	const t = fakePds();
	const a = randomMii('wiiu', rng(7));
	const b = randomMii('wii', rng(8));
	const pa = await publish(t, a, { origin: 'file' });
	const pb = await publish(t, b);
	const all = await list(t);
	assert.equal(all.length, 2);
	assert.ok(all.every((s) => s.mii.ok));
	const got = await get(t, pa.rkey);
	assert.ok(got.mii.ok && got.mii.value.name === a.name);

	await update(t, pa.rkey, { ...a, name: 'Renamed' });
	const renamed = await get(t, pa.rkey);
	assert.ok(renamed.mii.ok && renamed.mii.value.name === 'Renamed');

	await setCurrent(t, pb);
	assert.equal((await getCurrent(t))?.uri, pb.uri);
	await remove(t, pa.rkey);
	assert.equal((await getCurrent(t))?.uri, pb.uri, 'removing another character keeps the pointer');
	await remove(t, pb.rkey);
	assert.equal(await getCurrent(t), undefined, 'removing the current character clears the pointer');
	assert.equal((await list(t)).length, 0);
});

test('publish uploads a composed render as a blob and embeds it', async () => {
	const t = fakePds();
	const p = await publish(t, randomMii('wiiu', rng(9)), { renderImage: { bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' } });
	const rec = t.store.get(p.uri).value;
	assert.equal(rec.render.mimeType, 'image/png');
});

test('an opted-in identity survives toRecord -> fromRecord', () => {
	const mii = { ...randomMii('wiiu', rng(12)), identity };
	const back = fromRecord(toRecord(mii, { includeIdentity: true }));
	assert.ok(back.ok, JSON.stringify(back));
	assert.deepEqual(back.value.identity, identity);
});
