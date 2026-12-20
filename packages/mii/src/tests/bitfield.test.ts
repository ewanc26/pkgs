import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readField, writeField, type Endian, type Field, type WordSize } from '../bits/bitfield.js';

const sizes: WordSize[] = [1, 2, 4];
const endians: Endian[] = ['be', 'le'];

test('every width/shift on every word size reads back what was written, touching no other bit', () => {
	for (const size of sizes) {
		for (const endian of endians) {
			for (let width = 1; width <= size * 8; width++) {
				for (let shift = 0; shift + width <= size * 8; shift++) {
					const f: Field = { key: 'x', offset: 1, size, endian, shift, width };
					const max = 2 ** width - 1;
					for (const value of new Set([0, 1, max, Math.floor(max / 2), max - 1].filter((v) => v >= 0))) {
						for (const background of [0x00, 0xff]) {
							const bytes = new Uint8Array(size + 2).fill(background);
							writeField(bytes, f, value);
							assert.equal(readField(bytes, f), value);
							// Bits outside the field keep the background.
							const mask = new Uint8Array(size + 2).fill(background);
							writeField(mask, f, background ? max : 0);
							assert.deepEqual(bytes.subarray(0, 1), mask.subarray(0, 1));
							assert.equal(bytes[size + 1], background);
							// Writing the field's own background value is a no-op.
							const again = Uint8Array.from(mask);
							writeField(again, f, background ? max : 0);
							assert.deepEqual(again, mask);
						}
					}
				}
			}
		}
	}
});

test('a value that does not fit is rejected', () => {
	const f: Field = { key: 'x', offset: 0, size: 1, endian: 'be', shift: 0, width: 3 };
	assert.throws(() => writeField(new Uint8Array(1), f, 8), RangeError);
	assert.throws(() => writeField(new Uint8Array(1), f, -1), RangeError);
	assert.throws(() => writeField(new Uint8Array(1), f, 1.5), RangeError);
});

test('byte order: the same value lands in different bytes for be and le', () => {
	const be = new Uint8Array(2);
	const le = new Uint8Array(2);
	writeField(be, { key: 'x', offset: 0, size: 2, endian: 'be', shift: 0, width: 16 }, 0x1234);
	writeField(le, { key: 'x', offset: 0, size: 2, endian: 'le', shift: 0, width: 16 }, 0x1234);
	assert.deepEqual([...be], [0x12, 0x34]);
	assert.deepEqual([...le], [0x34, 0x12]);
});
