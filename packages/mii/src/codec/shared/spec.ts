import type { Endian, Field } from '../../bits/bitfield.js';
import type { Generation } from '../../model/types.js';

export interface StringSpec {
	path: 'name' | 'creatorName';
	offset: number;
	units: number;
	endian: Endian;
}

export interface BytesSpec {
	path: 'miiId' | 'systemId' | 'creatorMac';
	offset: number;
	length: number;
}

export interface FormatSpec {
	id: 'rcd' | 'ffsd';
	generation: Generation;
	size: number;
	fields: Field[];
	strings: StringSpec[];
	bytes: BytesSpec[];
	/** Trailing CRC16 over bytes [0, crcOver), stored big-endian at crcAt. */
	crc?: { over: number; at: number };
	/** Defaults for uninterpreted fields when building a Mii that has no `unknown` entry. */
	unknownDefaults: Record<string, number>;
	/**
	 * A normal (not special, not foreign) Mii ID for `now`. Used on build when a Mii
	 * carries no ID, so exported files are ordinary editable Miis.
	 */
	newMiiId: (now: Date) => Uint8Array;
}

export interface BuildOptions {
	/** Time used for a generated Mii ID; defaults to the current time. */
	now?: Date;
}

/** Give every `_` filler a unique key derived from its position. */
export function nameFillers(fields: Field[]): Field[] {
	return fields.map((f, i) => (f.key === '_' ? { ...f, key: `_${f.offset.toString(16)}_${f.shift}_${i}` } : f));
}
