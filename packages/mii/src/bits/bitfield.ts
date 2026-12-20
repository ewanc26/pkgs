/**
 * Bitfield access on a byte array. A field lives inside a word of 1, 2 or 4
 * bytes; `shift` is the position of its least significant bit within the word
 * once the word has been read in the chosen byte order.
 */
export type Endian = 'be' | 'le';
export type WordSize = 1 | 2 | 4;

export interface Field {
	key: string;
	offset: number;
	size: WordSize;
	endian: Endian;
	shift: number;
	width: number;
}

export function maskOf(width: number): number {
	return width >= 32 ? 0xffffffff : 2 ** width - 1;
}

/** Read an unsigned word; the caller guarantees offset + size <= bytes.length. */
export function readWord(bytes: Uint8Array, offset: number, size: WordSize, endian: Endian): number {
	let v = 0;
	for (let i = 0; i < size; i++) {
		const b = bytes[endian === 'be' ? offset + i : offset + size - 1 - i];
		v = v * 256 + b;
	}
	return v;
}

export function writeWord(
	bytes: Uint8Array,
	offset: number,
	size: WordSize,
	endian: Endian,
	value: number
): void {
	let v = value;
	for (let i = 0; i < size; i++) {
		const b = v % 256;
		v = Math.floor(v / 256);
		bytes[endian === 'be' ? offset + size - 1 - i : offset + i] = b;
	}
}

export function readField(bytes: Uint8Array, f: Field): number {
	const word = readWord(bytes, f.offset, f.size, f.endian);
	return Math.floor(word / 2 ** f.shift) % 2 ** f.width;
}

/** Write `value` into the field, leaving every other bit of the word alone. */
export function writeField(bytes: Uint8Array, f: Field, value: number): void {
	if (!Number.isInteger(value) || value < 0 || value > maskOf(f.width)) {
		throw new RangeError(`${f.key}: ${value} does not fit in ${f.width} bits`);
	}
	const word = readWord(bytes, f.offset, f.size, f.endian);
	const unit = 2 ** f.shift;
	const old = Math.floor(word / unit) % 2 ** f.width;
	writeWord(bytes, f.offset, f.size, f.endian, word + (value - old) * unit);
}

type Spec = ReadonlyArray<readonly [string, number]>;

function check(offset: number, size: WordSize, spec: Spec): void {
	const total = spec.reduce((n, [, w]) => n + w, 0);
	if (total !== size * 8) {
		throw new Error(`layout at 0x${offset.toString(16)} covers ${total} bits, expected ${size * 8}`);
	}
}

/** Fields listed from the most significant bit downward (the Wii struct order). */
export function msbFirst(offset: number, size: WordSize, endian: Endian, spec: Spec): Field[] {
	check(offset, size, spec);
	let pos = size * 8;
	return spec.map(([key, width]) => {
		pos -= width;
		return { key, offset, size, endian, shift: pos, width };
	});
}

/** Fields listed from the least significant bit upward (the 3dbrew order). */
export function lsbFirst(offset: number, size: WordSize, endian: Endian, spec: Spec): Field[] {
	check(offset, size, spec);
	let pos = 0;
	return spec.map(([key, width]) => {
		const f = { key, offset, size, endian, shift: pos, width };
		pos += width;
		return f;
	});
}
