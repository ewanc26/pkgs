import {
	EYE_COLOURS,
	FAVOURITE_COLOURS,
	GLASSES_COLOURS,
	HAIR_COLOURS,
	MOUTH_COLOURS,
	SKIN_COLOURS
} from '@ewanc26/mii/render';

/** One selectable colour: a plain name and its screen colour. */
export interface Swatch {
	name: string;
	hex: string;
}

/** The package's palettes, with plain names of our own. */
const named = (colours: readonly string[], names: string[]): Swatch[] => colours.map((hex, i) => ({ name: names[i], hex }));

export const SKIN: Swatch[] = named(SKIN_COLOURS, ['Pale', 'Golden', 'Tan', 'Rosy', 'Brown', 'Dark brown']);

export const HAIR: Swatch[] = named(HAIR_COLOURS, ['Black', 'Dark brown', 'Auburn', 'Chestnut', 'Grey', 'Olive brown', 'Light brown', 'Blond']);

export const EYES: Swatch[] = named(EYE_COLOURS, ['Black', 'Grey', 'Brown', 'Olive', 'Blue', 'Green']);

export const MOUTH: Swatch[] = named(MOUTH_COLOURS, ['Orange', 'Red', 'Pink', 'Peach', 'Brown']);

export const GLASSES: Swatch[] = named(GLASSES_COLOURS, ['Black', 'Brown', 'Red', 'Navy', 'Amber', 'Grey']);

export const FAVOURITE: Swatch[] = named(FAVOURITE_COLOURS, ['Red', 'Orange', 'Yellow', 'Lime', 'Green', 'Blue', 'Sky blue', 'Pink', 'Purple', 'Brown', 'White', 'Black']);

/** The palette each colour field picks from. */
export const PALETTES: Record<string, Swatch[]> = {
	'face.skin': SKIN,
	'hair.colour': HAIR,
	'eyebrows.colour': HAIR,
	'facialHair.colour': HAIR,
	'eyes.colour': EYES,
	'mouth.colour': MOUTH,
	'glasses.colour': GLASSES,
	favouriteColour: FAVOURITE
};

export const hexOf = (palette: Swatch[], index: number | undefined): string => (palette[index ?? 0] ?? palette[0]).hex;

/** Scales a #rrggbb colour's brightness, for simple shading. */
export function shade(hex: string, by: number): string {
	const n = parseInt(hex.slice(1), 16);
	const part = (v: number) => Math.max(0, Math.min(255, Math.round(v * by))).toString(16).padStart(2, '0');
	return `#${part(n >> 16)}${part((n >> 8) & 255)}${part(n & 255)}`;
}
