import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EDITOR_ORDER_WIIU, RANGES, toRecord, validStyleIds, type Generation, type Mii, type OrderedPart } from '../index.js';
import * as character from '../lexicons/click/croft/mii/character.defs.js';
import { randomMii, rng } from './random.js';

const valid = (record: unknown) => character.main.$safeValidate(JSON.parse(JSON.stringify(record)));
const at = (o: any, path: string, value?: number) => {
	const keys = path.split('.');
	const parent = keys.slice(0, -1).reduce((t, k) => t?.[k], o);
	if (value !== undefined && parent && keys.at(-1)! in parent) parent[keys.at(-1)!] = value;
	return parent?.[keys.at(-1)!];
};

for (const gen of ['wii', 'wiiu'] as Generation[]) {
	for (const end of ['min', 'max'] as const) {
		test(`${gen}: every field at its ${end} is a valid record`, () => {
			const mii = randomMii(gen, rng(1)) as Mii;
			for (const [path, range] of Object.entries(RANGES[gen])) if (at(mii, path) !== undefined) at(mii, path, range[end]);
			// Wii U style IDs are sparse: use the lowest or highest the editor offers.
			if (gen === 'wiiu')
				for (const part of Object.keys(EDITOR_ORDER_WIIU) as OrderedPart[]) {
					const ids = [...validStyleIds(part)];
					const target = (mii as any)[part];
					if (target && 'style' in target) target.style = end === 'min' ? Math.min(...ids) : Math.max(...ids);
				}
			assert.ok(valid(toRecord(mii)).success);
		});
	}
	test(`${gen}: 500 random Miis make valid records`, () => {
		const next = rng(9);
		for (let i = 0; i < 500; i++) assert.ok(valid(toRecord(randomMii(gen, next))).success, `Mii ${i}`);
	});
}

test('the schema rejects values out of range', () => {
	const record = JSON.parse(JSON.stringify(toRecord(randomMii('wiiu', rng(2)))));
	assert.equal(valid({ ...record, height: 200 }).success, false);
	assert.equal(valid({ ...record, eyes: { ...record.eyes, rotation: 40 } }).success, false);
});

test('every lexicon document is a lexicon 1 schema whose id matches its path', () => {
	for (const name of ['defs', 'character', 'current']) {
		const doc = JSON.parse(readFileSync(new URL(`../../lexicons/click/croft/mii/${name}.json`, import.meta.url), 'utf8'));
		assert.equal(doc.lexicon, 1);
		assert.equal(doc.id, `click.croft.mii.${name}`);
	}
});
