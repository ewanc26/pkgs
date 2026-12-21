/** Lights one point of a surface. See docs/picture.md. */
import { EDGE, LEAST_LIGHT, LIGHT, type Material } from '../data/lighting.js';

export type Vector = [number, number, number];

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function normalise(v: Vector): void {
	const length = Math.hypot(v[0], v[1], v[2]) || 1;
	for (let k = 0; k < 3; k++) v[k] /= length;
}

/**
 * Lights `colour` (0-1) in place. `toEye` and `normal` have length 1; `strand` is shorter where strands part ways.
 * `surface` is the mesh's own 0-1 weights: how much the highlight ignores the strands,
 * how strong it is, one of unknown use, and how strong the glow at the edge is.
 */
export function shade(colour: number[], material: Material, normal: Vector, toEye: Vector, surface: readonly number[], strand?: Vector): void {
	const facing = dot(normal, LIGHT);
	const diffuse = material.diffuse * Math.max(LEAST_LIGHT, facing);

	let highlight = 0;
	if (material.shine > 0) {
		// The light's reflection, as seen from the camera.
		const smooth = Math.max(0, 2 * facing * dot(normal, toEye) - dot(LIGHT, toEye)) ** material.power;
		const mix = strand ? surface[0] : 1;
		highlight = material.shine * surface[1] * (smooth * mix + (strand ? alongStrand(strand, toEye) ** material.power * (1 - mix) : 0));
	}
	const edge = EDGE.strength * (surface[3] * (1 - Math.abs(normal[2]))) ** EDGE.power;
	for (let k = 0; k < 3; k++) colour[k] = Math.min(1, colour[k] * (material.ambient[k] + diffuse) + highlight + edge);
}

/** Kajiya and Kay's hair highlight (1989): each strand is a thin cylinder reflecting a cone of light. */
function alongStrand(strand: Vector, toEye: Vector): number {
	const light = dot(strand, LIGHT);
	const eye = dot(strand, toEye);
	return Math.max(0, Math.sqrt(Math.max(0, 1 - light * light)) * Math.sqrt(Math.max(0, 1 - eye * eye)) - light * eye);
}
