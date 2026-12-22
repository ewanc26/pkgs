import { readField, writeField } from '../../bits/bitfield.js';
import { crc16 } from '../../bits/crc16.js';
import { RANGES } from '../../data/ranges.js';
import { validStyleIds, type OrderedPart } from '../../data/editor-order.js';
import type { Identity, Mii } from '../../model/types.js';
import type { Issue, ParseOptions, Result } from '../../model/result.js';
import { getValue, setValue } from './access.js';
import type { BuildOptions, FormatSpec } from './spec.js';

const WIIU_ID_PARTS: Record<string, OrderedPart> = {
	'face.shape': 'face',
	'hair.style': 'hair',
	'eyebrows.style': 'eyebrows',
	'eyes.style': 'eyes',
	'nose.style': 'nose',
	'mouth.style': 'mouth'
};

/** Range and style checks for a Mii against its own generation. */
export function validateMii(mii: Mii): Issue[] {
	const issues: Issue[] = [];
	const ranges = RANGES[mii.generation];
	for (const [path, r] of Object.entries(ranges)) {
		const v = getValue(mii, path);
		if (v === undefined) {
			issues.push({ code: 'range', path, message: `${path} is missing` });
		} else if (!Number.isInteger(v) || v < r.min || v > r.max) {
			const style = path.endsWith('.style') || path.endsWith('.shape');
			issues.push({
				code: style ? 'style' : 'range',
				path,
				value: v,
				message: `${path} ${v} is outside ${r.min}-${r.max} for ${mii.generation}`
			});
		}
	}
	if (mii.generation === 'wiiu') {
		for (const [path, part] of Object.entries(WIIU_ID_PARTS)) {
			const v = getValue(mii, path);
			if (v !== undefined && !validStyleIds(part).has(v) && !issues.some((i) => i.path === path)) {
				issues.push({ code: 'style', path, value: v, message: `${path} ${v} is not a valid Wii U style ID` });
			}
		}
	}
	for (const key of ['name', 'creatorName'] as const) {
		if ([...mii[key]].length > 10 || mii[key].length > 10) {
			issues.push({ code: 'name', path: key, message: `${key} is longer than 10 UTF-16 code units` });
		}
	}
	return issues;
}

function readString(bytes: Uint8Array, offset: number, units: number, endian: 'be' | 'le', issues: Issue[], path: string): string {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let out = '';
	let ended = false;
	for (let i = 0; i < units; i++) {
		const u = view.getUint16(offset + i * 2, endian === 'le');
		if (u === 0) {
			ended = true;
			continue;
		}
		if (ended) {
			issues.push({ code: 'name', path, message: `${path} has data after its terminator` });
			break;
		}
		out += String.fromCharCode(u);
	}
	return out;
}

function writeString(bytes: Uint8Array, offset: number, units: number, endian: 'be' | 'le', s: string): void {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	for (let i = 0; i < units; i++) {
		view.setUint16(offset + i * 2, i < s.length ? s.charCodeAt(i) : 0, endian === 'le');
	}
}

export function parseWith(spec: FormatSpec, bytes: Uint8Array, options: ParseOptions = {}): Result<Mii> {
	const strict = options.strict ?? true;
	if (bytes.length !== spec.size) {
		return {
			ok: false,
			errors: [{ code: 'length', message: `expected ${spec.size} bytes, got ${bytes.length}`, value: bytes.length }],
			warnings: []
		};
	}
	const issues: Issue[] = [];
	if (spec.crc) {
		const stored = (bytes[spec.crc.at] << 8) | bytes[spec.crc.at + 1];
		const actual = crc16(bytes.subarray(0, spec.crc.over));
		if (stored !== actual) {
			issues.push({ code: 'crc', message: `CRC16 is 0x${stored.toString(16)}, computed 0x${actual.toString(16)}`, value: stored });
		}
	}
	const mii: Record<string, unknown> = { generation: spec.generation };
	const unknown: Record<string, number> = {};
	for (const f of spec.fields) {
		const v = readField(bytes, f);
		if (f.key.startsWith('_')) unknown[f.key] = v;
		else setValue(mii, f.key, v);
	}
	for (const s of spec.strings) mii[s.path] = readString(bytes, s.offset, s.units, s.endian, issues, s.path);
	const identity: Identity = {};
	for (const b of spec.bytes) identity[b.path] = bytes.slice(b.offset, b.offset + b.length);
	mii.identity = identity;
	mii.unknown = unknown;
	const value = mii as unknown as Mii;
	issues.push(...validateMii(value));
	if (strict && issues.length > 0) return { ok: false, errors: issues, warnings: [] };
	return { ok: true, value, warnings: issues };
}

/** Throws RangeError when the Mii does not fit the format; use validateMii first for details. */
export function buildWith(spec: FormatSpec, mii: Mii, options: BuildOptions = {}): Uint8Array {
	if (mii.generation !== spec.generation) {
		throw new RangeError(`cannot build a ${mii.generation} Mii as ${spec.id}`);
	}
	const out = new Uint8Array(spec.size);
	for (const f of spec.fields) {
		if (f.key.startsWith('_')) {
			writeField(out, f, mii.unknown?.[f.key] ?? spec.unknownDefaults[f.key] ?? 0);
			continue;
		}
		const v = getValue(mii, f.key);
		if (v === undefined) throw new RangeError(`${f.key} is required by ${spec.id}`);
		writeField(out, f, v);
	}
	for (const s of spec.strings) {
		if (mii[s.path].length > s.units) throw new RangeError(`${s.path} is longer than ${s.units} code units`);
		writeString(out, s.offset, s.units, s.endian, mii[s.path]);
	}
	for (const b of spec.bytes) {
		let v = mii.identity?.[b.path];
		if (!v && b.path === 'miiId') v = spec.newMiiId(options.now ?? new Date());
		if (v) {
			if (v.length !== b.length) throw new RangeError(`identity.${b.path} must be ${b.length} bytes`);
			out.set(v, b.offset);
		}
	}
	if (spec.crc) {
		const c = crc16(out.subarray(0, spec.crc.over));
		out[spec.crc.at] = c >> 8;
		out[spec.crc.at + 1] = c & 0xff;
	}
	return out;
}
