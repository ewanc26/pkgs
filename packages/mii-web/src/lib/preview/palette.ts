/** One selectable colour: a plain name and an approximate screen colour. */
export interface Swatch {
	name: string;
	hex: string;
}

/**
 * Approximate colours, matched by eye and rounded from renders on the maintainer's own
 * machine. They are close stand-ins for picking and previewing, not the console's exact values.
 */
export const SKIN: Swatch[] = [
	{ name: 'Pale', hex: '#ffe6c4' },
	{ name: 'Golden', hex: '#ffcc88' },
	{ name: 'Tan', hex: '#f59662' },
	{ name: 'Rosy', hex: '#ffc2a6' },
	{ name: 'Brown', hex: '#d0704c' },
	{ name: 'Dark brown', hex: '#884f3c' }
];

export const HAIR: Swatch[] = [
	{ name: 'Black', hex: '#2d2826' },
	{ name: 'Dark brown', hex: '#542f1e' },
	{ name: 'Auburn', hex: '#742818' },
	{ name: 'Chestnut', hex: '#984d22' },
	{ name: 'Grey', hex: '#94949c' },
	{ name: 'Olive brown', hex: '#64501e' },
	{ name: 'Light brown', hex: '#a67028' },
	{ name: 'Blond', hex: '#f8c060' }
];

export const EYES: Swatch[] = [
	{ name: 'Black', hex: '#1c1c1c' },
	{ name: 'Grey', hex: '#6c7470' },
	{ name: 'Brown', hex: '#66402c' },
	{ name: 'Olive', hex: '#66683a' },
	{ name: 'Blue', hex: '#4a55b0' },
	{ name: 'Green', hex: '#3a7860' }
];

export const MOUTH: Swatch[] = [
	{ name: 'Orange', hex: '#dc5a18' },
	{ name: 'Red', hex: '#ee1c14' },
	{ name: 'Pink', hex: '#f05058' },
	{ name: 'Peach', hex: '#f09a78' },
	{ name: 'Brown', hex: '#8c5040' }
];

export const GLASSES: Swatch[] = [
	{ name: 'Black', hex: '#1c1c1c' },
	{ name: 'Brown', hex: '#603814' },
	{ name: 'Red', hex: '#b01410' },
	{ name: 'Navy', hex: '#24346c' },
	{ name: 'Amber', hex: '#b06400' },
	{ name: 'Grey', hex: '#7a726a' }
];

export const FAVOURITE: Swatch[] = [
	{ name: 'Red', hex: '#e83c32' },
	{ name: 'Orange', hex: '#ff8838' },
	{ name: 'Yellow', hex: '#ffee40' },
	{ name: 'Lime', hex: '#92e840' },
	{ name: 'Green', hex: '#20924e' },
	{ name: 'Blue', hex: '#2a64ca' },
	{ name: 'Sky blue', hex: '#58c2f4' },
	{ name: 'Pink', hex: '#ff7698' },
	{ name: 'Purple', hex: '#8c46c4' },
	{ name: 'Brown', hex: '#645436' },
	{ name: 'White', hex: '#f4f4f4' },
	{ name: 'Black', hex: '#363632' }
];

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
