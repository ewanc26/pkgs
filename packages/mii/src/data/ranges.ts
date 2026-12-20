import type { Generation } from '../model/types.js';

export interface Range {
	min: number;
	max: number;
	/** Documented default. Absent where no source documents one. */
	default?: number;
}

/**
 * Inclusive ranges per model path. Wii: WiiBrew "Mii data". Wii U: 3dbrew
 * "Mii" value table. A path missing from a generation's table does not exist
 * in that format.
 */
const COMMON: Record<string, Range> = {
	'birthday.month': { min: 0, max: 12 },
	'birthday.day': { min: 0, max: 31 },
	favouriteColour: { min: 0, max: 11 },
	height: { min: 0, max: 127 },
	weight: { min: 0, max: 127 },
	'face.skin': { min: 0, max: 5 },
	'hair.colour': { min: 0, max: 7 },
	'eyebrows.colour': { min: 0, max: 7 },
	'eyebrows.scale': { min: 0, max: 8, default: 4 },
	'eyebrows.yPosition': { min: 3, max: 18, default: 10 },
	'eyebrows.xSpacing': { min: 0, max: 12, default: 2 },
	'eyes.colour': { min: 0, max: 5 },
	'eyes.scale': { min: 0, max: 7, default: 4 },
	'eyes.rotation': { min: 0, max: 7 },
	'eyes.xSpacing': { min: 0, max: 12, default: 2 },
	'eyes.yPosition': { min: 0, max: 18, default: 12 },
	'nose.scale': { min: 0, max: 8, default: 4 },
	'nose.yPosition': { min: 0, max: 18, default: 9 },
	'mouth.scale': { min: 0, max: 8, default: 4 },
	'mouth.yPosition': { min: 0, max: 18, default: 13 },
	'glasses.style': { min: 0, max: 8 },
	'glasses.colour': { min: 0, max: 5 },
	'glasses.scale': { min: 0, max: 7, default: 4 },
	'glasses.yPosition': { min: 0, max: 20, default: 10 },
	'facialHair.colour': { min: 0, max: 7 },
	'facialHair.scale': { min: 0, max: 8, default: 4 },
	'facialHair.yPosition': { min: 0, max: 16, default: 10 },
	'mole.scale': { min: 0, max: 8, default: 4 },
	'mole.xPosition': { min: 0, max: 16, default: 2 },
	'mole.yPosition': { min: 0, max: 30, default: 20 }
};

export const RANGES: Record<Generation, Record<string, Range>> = {
	wii: {
		...COMMON,
		'face.shape': { min: 0, max: 7 },
		'face.feature': { min: 0, max: 11 },
		'hair.style': { min: 0, max: 71 },
		'eyebrows.style': { min: 0, max: 23 },
		'eyebrows.rotation': { min: 0, max: 11 },
		'eyes.style': { min: 0, max: 47 },
		'nose.style': { min: 0, max: 11 },
		'mouth.style': { min: 0, max: 23 },
		'mouth.colour': { min: 0, max: 2 },
		'facialHair.mustache': { min: 0, max: 3 },
		'facialHair.beard': { min: 0, max: 3 }
	},
	wiiu: {
		...COMMON,
		'face.shape': { min: 0, max: 11 },
		'face.wrinkles': { min: 0, max: 11 },
		'face.makeup': { min: 0, max: 11 },
		'hair.style': { min: 0, max: 0x83 },
		'eyebrows.style': { min: 0, max: 0x17 },
		'eyebrows.yScale': { min: 0, max: 6 },
		'eyebrows.rotation': { min: 0, max: 11 },
		'eyes.style': { min: 0, max: 0x3b },
		'eyes.yScale': { min: 0, max: 6 },
		'nose.style': { min: 0, max: 0x11 },
		'mouth.style': { min: 0, max: 0x23 },
		'mouth.colour': { min: 0, max: 4 },
		'mouth.yScale': { min: 0, max: 6 },
		'facialHair.mustache': { min: 0, max: 5 },
		'facialHair.beard': { min: 0, max: 5 }
	}
};
