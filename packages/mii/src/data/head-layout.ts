/**
 * Where each mesh of the head goes, in the face library's own units.
 *
 * Solved from meshes exported by a local reference renderer, matched vertex by vertex to
 * the maintainer's own face library with no residual. See docs/mask.md.
 */

/** Shape-table slot of each part's style 0 (style 1 for beards, whose 0 is "none"). */
export const SHAPES = { beard: 4, cap: 7, face: 271, glasses: 283, mask: 284, noseLine: 296, nose: 314, hair: 332, forehead: 596 } as const;

/** Per face shape: how far everything on the head moves up, the nose and glasses forward, and the beard up and forward. */
export const FACES: readonly { up: number; forward: number; beard: readonly [number, number] }[] = [
	{ up: 0, forward: 0, beard: [0, 0] },
	{ up: 0, forward: 0, beard: [0.51, 0.05] },
	{ up: 3, forward: 0, beard: [-1.71, -1.31] },
	{ up: 0, forward: 0, beard: [-3.11, 1.82] },
	{ up: 0, forward: 0.5, beard: [-0.99, 2.52] },
	{ up: 0, forward: 0, beard: [-0.92, 3.67] },
	{ up: 3, forward: 0, beard: [-2.65, 1.27] },
	{ up: 3, forward: 0, beard: [-2.48, -0.6] },
	{ up: 1.5, forward: 0, beard: [0.16, 1.55] },
	{ up: -2, forward: 0, beard: [-1.49, 0.05] },
	{ up: 1.5, forward: 0, beard: [0.21, 0.54] },
	{ up: 3, forward: 0, beard: [-5.41, 2.48] }
];

/** Size is base + step * scale; height is y - yStep * yPosition. */
export const NOSE = { base: 0.4, step: 0.175, y: 36.5, z: 26 };
export const GLASSES = { base: 0.4, step: 0.15, y: 46, z: 28 };
export const HEIGHT_STEP = 1.5;

/** Texture slot of hair style 0's hat. Most hats have no texture of their own. */
export const CAP_TEXTURES = 3;
