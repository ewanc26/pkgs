import { msbFirst } from '../../bits/bitfield.js';
import { nameFillers, type FormatSpec } from '../shared/spec.js';

/** Wii RCD, 74 bytes, big-endian. Layout: WiiBrew "Mii data" (docs/formats.md section 1). */
export const RCD_SIZE = 0x4a;

const be = 'be' as const;

export const RCD_SPEC: FormatSpec = {
	id: 'rcd',
	generation: 'wii',
	size: RCD_SIZE,
	fields: nameFillers([
		...msbFirst(0x00, 2, be, [['_', 1], ['sex', 1], ['birthday.month', 4], ['birthday.day', 5], ['favouriteColour', 4], ['favourite', 1]]),
		...msbFirst(0x16, 1, be, [['height', 8]]),
		...msbFirst(0x17, 1, be, [['weight', 8]]),
		...msbFirst(0x20, 2, be, [['face.shape', 3], ['face.skin', 3], ['face.feature', 4], ['_', 3], ['_', 1], ['_', 1], ['_', 1]]),
		...msbFirst(0x22, 2, be, [['hair.style', 7], ['hair.colour', 3], ['hair.flip', 1], ['_', 5]]),
		...msbFirst(0x24, 4, be, [['eyebrows.style', 5], ['_', 1], ['eyebrows.rotation', 4], ['_', 6], ['eyebrows.colour', 3], ['eyebrows.scale', 4], ['eyebrows.yPosition', 5], ['eyebrows.xSpacing', 4]]),
		...msbFirst(0x28, 4, be, [['eyes.style', 6], ['_', 2], ['eyes.rotation', 3], ['eyes.yPosition', 5], ['eyes.colour', 3], ['_', 1], ['eyes.scale', 3], ['eyes.xSpacing', 4], ['_', 5]]),
		...msbFirst(0x2c, 2, be, [['nose.style', 4], ['nose.scale', 4], ['nose.yPosition', 5], ['_', 3]]),
		...msbFirst(0x2e, 2, be, [['mouth.style', 5], ['mouth.colour', 2], ['mouth.scale', 4], ['mouth.yPosition', 5]]),
		...msbFirst(0x30, 2, be, [['glasses.style', 4], ['glasses.colour', 3], ['_', 1], ['glasses.scale', 3], ['glasses.yPosition', 5]]),
		...msbFirst(0x32, 2, be, [['facialHair.mustache', 2], ['facialHair.beard', 2], ['facialHair.colour', 3], ['facialHair.scale', 4], ['facialHair.yPosition', 5]]),
		...msbFirst(0x34, 2, be, [['mole.enabled', 1], ['mole.scale', 4], ['mole.yPosition', 5], ['mole.xPosition', 5], ['_', 1]])
	]),
	strings: [
		{ path: 'name', offset: 0x02, units: 10, endian: be },
		{ path: 'creatorName', offset: 0x36, units: 10, endian: be }
	],
	bytes: [
		{ path: 'miiId', offset: 0x18, length: 4 },
		{ path: 'systemId', offset: 0x1c, length: 4 }
	],
	// The first bit is 1 in the one real console Mii we can check; WiiBrew says it has no effect.
	unknownDefaults: { _0_15_0: 1 }
};
