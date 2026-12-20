import { lsbFirst } from '../../bits/bitfield.js';
import { nameFillers, type FormatSpec } from '../shared/spec.js';

/** Seconds from the Unix epoch to 2010-01-01T00:00:00Z, the 3DS/Wii U Mii ID epoch (3dbrew). */
const EPOCH_2010 = Date.UTC(2010, 0, 1) / 1000;

/** FFSD / CFLStoreData, 96 bytes, little-endian, CRC16 at 0x5E. Layout: 3dbrew "Mii" (docs/formats.md section 2). */
export const FFSD_SIZE = 0x60;

const le = 'le' as const;

export const FFSD_SPEC: FormatSpec = {
	id: 'ffsd',
	generation: 'wiiu',
	size: FFSD_SIZE,
	fields: nameFillers([
		...lsbFirst(0x00, 1, le, [['_version', 8]]),
		...lsbFirst(0x01, 1, le, [['_flags', 8]]),
		...lsbFirst(0x02, 1, le, [['_slot', 8]]),
		...lsbFirst(0x03, 1, le, [['_origin', 8]]),
		...lsbFirst(0x16, 2, le, [['_pad16', 16]]),
		...lsbFirst(0x18, 2, le, [['sex', 1], ['birthday.month', 4], ['birthday.day', 5], ['favouriteColour', 4], ['favourite', 1], ['_', 1]]),
		...lsbFirst(0x2e, 1, le, [['height', 8]]),
		...lsbFirst(0x2f, 1, le, [['weight', 8]]),
		...lsbFirst(0x30, 1, le, [['_noShare', 1], ['face.shape', 4], ['face.skin', 3]]),
		...lsbFirst(0x31, 1, le, [['face.wrinkles', 4], ['face.makeup', 4]]),
		...lsbFirst(0x32, 1, le, [['hair.style', 8]]),
		...lsbFirst(0x33, 1, le, [['hair.colour', 3], ['hair.flip', 1], ['_', 4]]),
		...lsbFirst(0x34, 4, le, [['eyes.style', 6], ['eyes.colour', 3], ['eyes.scale', 4], ['eyes.yScale', 3], ['eyes.rotation', 5], ['eyes.xSpacing', 4], ['eyes.yPosition', 5], ['_', 2]]),
		...lsbFirst(0x38, 4, le, [['eyebrows.style', 5], ['eyebrows.colour', 3], ['eyebrows.scale', 4], ['eyebrows.yScale', 3], ['_', 1], ['eyebrows.rotation', 4], ['_', 1], ['eyebrows.xSpacing', 4], ['eyebrows.yPosition', 5], ['_', 2]]),
		...lsbFirst(0x3c, 2, le, [['nose.style', 5], ['nose.scale', 4], ['nose.yPosition', 5], ['_', 2]]),
		...lsbFirst(0x3e, 2, le, [['mouth.style', 6], ['mouth.colour', 3], ['mouth.scale', 4], ['mouth.yScale', 3]]),
		...lsbFirst(0x40, 2, le, [['mouth.yPosition', 5], ['facialHair.mustache', 3], ['_', 8]]),
		...lsbFirst(0x42, 2, le, [['facialHair.beard', 3], ['facialHair.colour', 3], ['facialHair.scale', 4], ['facialHair.yPosition', 5], ['_', 1]]),
		...lsbFirst(0x44, 2, le, [['glasses.style', 4], ['glasses.colour', 3], ['glasses.scale', 4], ['glasses.yPosition', 5]]),
		...lsbFirst(0x46, 2, le, [['mole.enabled', 1], ['mole.scale', 4], ['mole.xPosition', 5], ['mole.yPosition', 5], ['_', 1]]),
		...lsbFirst(0x5c, 2, le, [['_pad5c', 16]])
	]),
	strings: [
		{ path: 'name', offset: 0x1a, units: 10, endian: le },
		{ path: 'creatorName', offset: 0x48, units: 10, endian: le }
	],
	bytes: [
		{ path: 'systemId', offset: 0x04, length: 8 },
		{ path: 'miiId', offset: 0x0c, length: 4 },
		{ path: 'creatorMac', offset: 0x10, length: 6 }
	],
	crc: { over: 0x5e, at: 0x5e },
	// Version 3; origin device 4 (Wii U/Switch) in bits 4-6 of byte 3; copying and sharing off.
	unknownDefaults: { _version: 3, _origin: 0x40 },
	// Bit 31 set = not special; bits 28-30 clear (3dbrew says bit 28 is "always set?", but the maintainer's own console Mii has it clear); low 28 bits = seconds since 2010 / 2. Big-endian.
	newMiiId(now) {
		const units = Math.floor((now.getTime() / 1000 - EPOCH_2010) / 2) % 2 ** 28;
		const v = 0x80000000 + units;
		return new Uint8Array([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
	}
};
