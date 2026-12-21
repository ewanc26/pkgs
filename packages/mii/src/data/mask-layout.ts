/**
 * Where each feature sits on the face mask, in units of 1/64 of the mask's width.
 *
 * Measured, not taken from any source: textures from the maintainer's own face library
 * were fitted to mask textures exported by a local reference renderer, to about a
 * hundredth of a pixel. See docs/mask.md for the method and residuals.
 */

/** Mask units across; the mask is square. */
export const MASK_UNITS = 64;
export const MASK_CENTRE = 32;

/** One step of a vertical position, for every feature. */
export const Y_STEP = 1.0765;
/** One step of eye or eyebrow spacing. */
export const SPACING_STEP = 0.8895;
/** Where the left eye and eyebrow hinge at spacing 0: a hair left of the centre line. */
export const HINGE = 31.98;
/** One step of rotation, and of a style's resting angle, in degrees. */
export const ROTATION_STEP = 11.25;
/** Eyes and eyebrows are turned in square space, then stretched vertically by this much. */
export const STRETCH = 1.0428;

/** Drawn width and height at size factor 1, and the height at position 0. */
export const EYE = { width: 9.471, height: 7.958, y: 18.448, neutral: 4 };
export const EYEBROW = { width: 8.986, height: 7.943, y: 16.549, neutral: 6 };
export const MOUTH = { width: 10.973, height: 8.224, y: 29.254 };
/** One half; the other is its mirror image, and they meet on the centre line. */
export const MUSTACHE = { width: 8.01, height: 16.46, y: 31.755 };
export const MOLE = { width: 1.764, height: 1.839, x: 17.767, xStep: 1.7792, y: 17.953 };

/** The angle each eye style is drawn at when its rotation is neutral, in rotation steps. */
export const EYE_REST: readonly number[] = [
	1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1, 1,
	0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 1, 1, 0, 0, 1, 1,
	1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 1
];

/** The same for eyebrow styles. */
export const EYEBROW_REST: readonly number[] = [
	0, 0, 1, -1, 0, -1, 0, -1, 2, -1, 0, -2, 1, 1, 0, 0, -1, -1, 0, 0,
	1, 0, -1, 0
];
