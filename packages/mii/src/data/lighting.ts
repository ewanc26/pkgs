/**
 * How the head is lit. Measured from pictures of the same head in different colours, which
 * separates light that takes on a part's colour from light added on top. See docs/picture.md.
 */
import type { HeadPartName } from '../render/head.js';

const DEGREE = Math.PI / 180;
const [ACROSS, UP] = [30 * DEGREE, 25 * DEGREE];

/** Direction towards the light: 30 degrees to the picture's left and 25 up, always from the camera's side. */
export const LIGHT: readonly [number, number, number] = [-Math.cos(UP) * Math.sin(ACROSS), Math.sin(UP), Math.cos(UP) * Math.cos(ACROSS)];

/** Even surfaces facing away from the light count as facing it this much. */
export const LEAST_LIGHT = 0.1;

/** Added at the outline, where the surface turns away from the camera. */
export const EDGE = { strength: 0.3, power: 2 };

export interface Material {
	/** Share of the part's colour that is always seen, for red, green and blue. */
	ambient: readonly [number, number, number];
	/** Share that depends on facing the light. */
	diffuse: number;
	/** Brightness of the white highlight. */
	shine: number;
	/** How tight the highlight is. */
	power: number;
}

const grey = (v: number): Material['ambient'] => [v, v, v];
const SKIN: Material = { ambient: [0.6205, 0.5475, 0.5475], diffuse: 0.45, shine: 0.21, power: 1.2 };
const MATT: Material = { ambient: grey(0.73), diffuse: 0.42, shine: 0, power: 1 };

export const MATERIALS: Record<HeadPartName, Material> = {
	face: SKIN,
	forehead: SKIN,
	nose: { ambient: [0.657, 0.6205, 0.6205], diffuse: 0.45, shine: 0.154, power: 1.5 },
	hair: { ambient: grey(0.73), diffuse: 0.42, shine: 0.245, power: 10 },
	cap: { ambient: grey(0.5475), diffuse: 0.4325, shine: 0.21, power: 1.5 },
	beard: MATT,
	mask: MATT,
	noseLine: MATT,
	glasses: MATT
};
