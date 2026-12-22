/** A finished picture of a Mii's head, drawn from the caller's own face library. See docs/picture.md. */
import { MATERIALS } from '../data/lighting.js';
import type { Mii } from '../model/types.js';
import { inflateRecord, type Archive } from './archive.js';
import { composeFace } from './face.js';
import { buildHead, type HeadMesh, type HeadPartName } from './head.js';
import { composeMask } from './mask.js';
import { rasterise, type Camera } from './raster.js';
import { dot, normalise, shade, type Vector } from './shade.js';
import { halvings, sample, type Image } from './sample.js';
import { decodeTexture } from './texture.js';

export type { Camera } from './raster.js';

/** How the reference frames a head on its own. */
export const CAMERAS = {
	/** The Mii Maker's close-up. */
	face: { distance: 57.553 / 0.14, height: 4.805 / 0.14, spread: Math.tan((7.5 * Math.PI) / 180) },
	/** The small icon other software asks for. */
	icon: { distance: 600, height: 34.5, spread: 43.2 / 500 }
} as const satisfies Record<string, Camera>;

export interface HeadPictureOptions {
	/** Pixels across; the picture is square. */
	size?: number;
	/** Pixels across the face mask. */
	maskSize?: number;
	camera?: Camera;
	/** Where the camera stands, in degrees round the head: `yaw` shows more of its own right side, `pitch` more of its top. */
	turn?: { yaw?: number; pitch?: number };
	/** Index into `EXPRESSIONS`; normal unless given. */
	expression?: number;
	/** Off gives every part its flat colour. */
	light?: boolean;
	/** RGBA, 0-255. See-through edges blend with its colour even where it is clear. Clear black unless given. */
	background?: readonly [number, number, number, number];
}

export interface HeadPicture {
	width: number;
	height: number;
	/** RGBA8, alpha not premultiplied. Pixels the head does not cover are the background's. */
	rgba: Uint8Array;
}

/** Drawn after everything solid, blended on and never hiding what follows. */
const SEE_THROUGH: ReadonlySet<HeadPartName> = new Set(['mask', 'noseLine', 'glasses']);

/** Draws the head without its body. */
export async function drawHead(archive: Archive, mii: Mii, options: HeadPictureOptions = {}): Promise<HeadPicture> {
	const { size = 512, maskSize = 512, camera = CAMERAS.face, light = true, turn = {}, background = [0, 0, 0, 0] } = options;
	const [meshes, mask, face] = await Promise.all([buildHead(archive, mii), composeMask(archive, mii, maskSize, options.expression), composeFace(archive, mii)]);

	const colour = new Float32Array(size * size * 3).map((_, i) => background[i % 3] / 255);
	const alpha = new Float32Array(size * size).fill(background[3] / 255);
	const eye = [0, camera.height, camera.distance];
	const nearest = new Float64Array(size * size);
	const texel = [0, 0, 0, 0];
	const surface = [0, 0, 0, 0];
	const [normal, toEye, strand]: Vector[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

	const axes = viewAxes(turn.yaw ?? 0, turn.pitch ?? 0);

	for (const mesh of meshes) {
		const levels = await imageFor(archive, mesh, mask, face);
		const blended = SEE_THROUGH.has(mesh.name);
		if (blended && !levels) continue;
		const base = [1, 3, 5].map((at) => parseInt(mesh.colour.slice(at, at + 2), 16) / 255);
		const { uvs } = mesh;
		// Everything is seen from the camera, light included, so turning the parts is all it takes.
		const positions = turned(mesh.positions, 3, axes, camera.height);
		const normals = turned(mesh.normals, 3, axes);
		const strands = mesh.strands && turned(new Int8Array(mesh.strands.buffer, mesh.strands.byteOffset, mesh.strands.length), 4, axes).map((v) => v / 127);

		const steps = levels && levels.length > 1 ? new Float64Array(6) : undefined;
		rasterise(positions, mesh.indices, camera, size, { bothSides: mesh.name === 'glasses', steps }, (pixel, a, b, c, depth, wa, wb, wc) => {
			if (blended ? depth <= nearest[pixel] : depth < nearest[pixel]) return;
			if (levels && uvs) {
				const at = (k: number, p: number, q: number, r: number): number => uvs[a * 2 + k] * p + uvs[b * 2 + k] * q + uvs[c * 2 + k] * r;
				const [u, v] = [at(0, wa, wb, wc), at(1, wa, wb, wc)];
				let shrink = 1;
				if (steps) {
					const { width, height } = levels[0];
					for (let k = 0; k < 6; k += 3) {
						const [p, q, r] = [steps[k], steps[k + 1], steps[k + 2]];
						shrink = Math.max(shrink, Math.hypot((at(0, p, q, r) - u) * width, (at(1, p, q, r) - v) * height));
					}
				}
				sample(levels, u, v, shrink, texel);
				tint(mesh.name, texel, base);
			} else {
				for (let k = 0; k < 3; k++) texel[k] = base[k];
				texel[3] = 1;
			}
			if (light) {
				for (let k = 0; k < 3; k++) {
					normal[k] = normals[a * 3 + k] * wa + normals[b * 3 + k] * wb + normals[c * 3 + k] * wc;
					toEye[k] = eye[k] - (positions[a * 3 + k] * wa + positions[b * 3 + k] * wb + positions[c * 3 + k] * wc);
					if (strands) strand[k] = strands[a * 4 + k] * wa + strands[b * 4 + k] * wb + strands[c * 4 + k] * wc;
				}
				for (let k = 0; k < 4; k++) surface[k] = (mesh.surface[a * 4 + k] * wa + mesh.surface[b * 4 + k] * wb + mesh.surface[c * 4 + k] * wc) / 255;
				normalise(normal);
				normalise(toEye);
				shade(texel, MATERIALS[mesh.name], normal, toEye, surface, strands && strand);
			}
			const cover = blended ? texel[3] : 1;
			for (let k = 0; k < 3; k++) colour[pixel * 3 + k] = texel[k] * cover + colour[pixel * 3 + k] * (1 - cover);
			alpha[pixel] = Math.min(1, cover * cover + alpha[pixel]);
			if (!blended) nearest[pixel] = depth;
		});
	}

	const rgba = new Uint8Array(size * size * 4);
	for (let i = 0; i < size * size; i++) {
		for (let k = 0; k < 3; k++) rgba[i * 4 + k] = Math.round(Math.min(1, colour[i * 3 + k]) * 255);
		rgba[i * 4 + 3] = Math.round(alpha[i] * 255);
	}
	return { width: size, height: size, rgba };
}

/** The camera's right, up and backward directions once it has moved round the head. */
function viewAxes(yaw: number, pitch: number): Vector[] {
	const [y, p] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180];
	return [
		[Math.cos(y), 0, Math.sin(y)],
		[Math.sin(y) * Math.sin(p), Math.cos(p), -Math.cos(y) * Math.sin(p)],
		[-Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)]
	];
}

/** Turns vectors about a point `height` up from the origin. `stride` is how many numbers each takes. */
function turned(from: Float32Array | Int8Array, stride: number, axes: readonly Vector[], height = 0): Float32Array {
	const out = new Float32Array(from.length);
	const v = [0, 0, 0];
	for (let i = 0; i < from.length; i += stride) {
		v[0] = from[i];
		v[1] = from[i + 1] - height;
		v[2] = from[i + 2];
		for (let k = 0; k < 3; k++) out[i + k] = dot(axes[k], v);
		out[i + 1] += height;
	}
	return out;
}

type Rgba = Pick<HeadPicture, 'width' | 'height' | 'rgba'>;

/** The part's texture, with as many smaller copies as the face library has. The mask and face have none. */
async function imageFor(archive: Archive, mesh: HeadMesh, mask: Rgba, face?: Rgba): Promise<Image[] | undefined> {
	const drawn = mesh.name === 'mask' ? mask : mesh.name === 'face' ? face : undefined;
	if (drawn) return [{ width: drawn.width, height: drawn.height, channels: 4, pixels: drawn.rgba }];
	const record = mesh.texture === undefined ? undefined : archive.textures[mesh.texture];
	if (!record || record.compressedSize === 0) return undefined;
	const bytes = await inflateRecord(archive, record);
	const texture = bytes && decodeTexture(bytes);
	return texture && !texture.placeholder ? halvings({ ...texture, channels: texture.bytesPerElement }, texture.levels) : undefined;
}

/** What a part's texture means: finished colours, a shade of the part's colour, or how solid it is. */
function tint(name: HeadPartName, texel: number[], base: readonly number[]): void {
	if (name === 'mask' || name === 'face') return;
	const [first, second] = texel;
	const shade = name === 'glasses' ? second : name === 'cap' ? first : 1;
	for (let k = 0; k < 3; k++) texel[k] = base[k] * shade;
	texel[3] = name === 'cap' ? 1 : first;
}
