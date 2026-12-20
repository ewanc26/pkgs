/**
 * Which face-library texture holds a given part style.
 *
 * Worked out from the maintainer's own FFLResHigh.dat (docs/ffra.md): the texture
 * table is laid out in runs of identical geometry, one run per part, and a style's
 * texture is the run's first slot plus the style ID. For wrinkles, makeup, glasses
 * and mustaches, style 0 means "none", so there is no texture for it and the run
 * starts at style 1. Indices are those of FFLResHigh and FFLResMiddle alike (the
 * texture tables of all four local archives have the same shape).
 *
 * Confirmed by comparing decoded textures with a reference render for the
 * maintainer's own Mii (eyes, eyebrows, nose, mouth, mustache); the others follow
 * from the run boundaries and counts. Nothing here comes from Nintendo code.
 */

export type TexturePart = 'eyes' | 'eyebrows' | 'nose' | 'mouth' | 'wrinkles' | 'makeup' | 'glasses' | 'mustache';

interface PartRun {
	/** Texture slot of the first style that has a texture. */
	first: number;
	/** The lowest style ID that has a texture (1 where style 0 is "none"). */
	firstStyle: number;
}

const RUNS: Record<TexturePart, PartRun> = {
	eyes: { first: 135, firstStyle: 0 },
	eyebrows: { first: 197, firstStyle: 0 },
	nose: { first: 299, firstStyle: 0 },
	mouth: { first: 256, firstStyle: 0 },
	wrinkles: { first: 222, firstStyle: 1 },
	makeup: { first: 234, firstStyle: 1 },
	glasses: { first: 246, firstStyle: 1 },
	mustache: { first: 294, firstStyle: 1 }
};

/** The single mole texture (a 32x32 dot). */
export const MOLE_TEXTURE = 255;

/** Texture slot for a style, or `undefined` for "none" and negative or fractional styles. */
export function textureIndex(part: TexturePart, style: number): number | undefined {
	const run = RUNS[part];
	if (!Number.isInteger(style) || style < run.firstStyle) return undefined;
	return run.first + (style - run.firstStyle);
}
