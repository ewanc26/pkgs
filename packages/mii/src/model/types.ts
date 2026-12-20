/** Format-agnostic Mii for the Wii and Wii U generation. */
export type Generation = 'wii' | 'wiiu';
export type Sex = 'male' | 'female';

/**
 * Style IDs are the numeric IDs of the declared `generation`'s format, not
 * editor-grid positions (see data/editor-order). A field a format lacks is
 * absent (`undefined`), never defaulted.
 */
export interface Mii {
	generation: Generation;
	name: string;
	creatorName: string;
	sex: Sex;
	birthday: { month: number; day: number };
	favouriteColour: number;
	favourite: boolean;
	height: number;
	weight: number;
	face: { shape: number; skin: number; wrinkles?: number; makeup?: number; feature?: number };
	hair: { style: number; colour: number; flip: boolean };
	eyebrows: Part;
	eyes: Part;
	nose: { style: number; scale: number; yPosition: number };
	mouth: { style: number; colour: number; scale: number; yScale?: number; yPosition: number };
	facialHair: { mustache: number; beard: number; colour: number; scale: number; yPosition: number };
	glasses: { style: number; colour: number; scale: number; yPosition: number };
	mole: { enabled: boolean; scale: number; xPosition: number; yPosition: number };
	/** Personally identifying; present only when parsed from a file, stripped on request. */
	identity?: Identity;
	/** Bits and bytes the model does not interpret, kept so build(parse(x)) is byte-identical. */
	unknown?: Record<string, number>;
}

export interface Part {
	style: number;
	colour: number;
	scale: number;
	yScale?: number;
	rotation: number;
	xSpacing: number;
	yPosition: number;
}

export interface Identity {
	miiId?: Uint8Array;
	systemId?: Uint8Array;
	creatorMac?: Uint8Array;
}
