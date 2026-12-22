/** The face mesh's own texture: skin with makeup, wrinkles and painted beards. See docs/mask.md. */
import { HAIR_COLOURS, SKIN_COLOURS } from '../data/palette.js';
import type { Mii } from '../model/types.js';
import { inflateRecord, type Archive } from './archive.js';
import { textureIndex } from './parts.js';
import { decodeTexture, type DecodedTexture } from './texture.js';

/** Texture slot of beard style 4; 5 follows it. Styles 1-3 are meshes. */
const PAINTED_BEARD = { firstStyle: 4, lastStyle: 5, slot: 1 };

export interface FaceImage {
	width: number;
	height: number;
	/** RGBA8, opaque. */
	rgba: Uint8Array;
}

const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/**
 * Draws the face texture from the caller's own face library: one half of the face, which
 * the mesh's coordinates mirror onto the other. `undefined` when the face is plain skin.
 */
export async function composeFace(archive: Archive, mii: Mii, width = 256, height = 512): Promise<FaceImage | undefined> {
	const { beard } = mii.facialHair;
	const painted = beard >= PAINTED_BEARD.firstStyle && beard <= PAINTED_BEARD.lastStyle;
	/** Bottom first. Makeup textures are already coloured; the others are masks for one colour. */
	const layers: { slot: number | undefined; colour?: number[] }[] = [
		{ slot: textureIndex('makeup', mii.face.makeup ?? 0) },
		{ slot: textureIndex('wrinkles', mii.face.wrinkles ?? 0), colour: [0, 0, 0] },
		{ slot: painted ? PAINTED_BEARD.slot + beard - PAINTED_BEARD.firstStyle : undefined, colour: channels(HAIR_COLOURS[mii.facialHair.colour] ?? HAIR_COLOURS[0]) }
	];

	const skin = channels(SKIN_COLOURS[mii.face.skin] ?? SKIN_COLOURS[0]);
	let out: Float32Array | undefined;
	for (const { slot, colour } of layers) {
		const record = slot === undefined ? undefined : archive.textures[slot];
		if (!record || record.compressedSize === 0) continue;
		const bytes = await inflateRecord(archive, record);
		const texture = bytes && decodeTexture(bytes);
		if (!texture || texture.placeholder) continue;
		out ??= new Float32Array(width * height * 3).map((_, i) => skin[i % 3]);
		drawOver(out, width, height, texture, colour);
	}
	if (!out) return undefined;
	const rgba = new Uint8Array(width * height * 4);
	for (let i = 0; i < width * height; i++) {
		for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round(out[i * 3 + c]);
		rgba[i * 4 + 3] = 255;
	}
	return { width, height, rgba };
}

/** Stretches a texture over the whole picture and blends it on by its alpha. */
function drawOver(out: Float32Array, width: number, height: number, texture: DecodedTexture, colour?: number[]): void {
	const { bytesPerElement: size, pixels } = texture;
	const alphaAt = size === 4 ? 3 : 0;
	const clamp = (v: number, max: number) => Math.max(0, Math.min(max - 1, v));
	const sample = [0, 0, 0, 0];
	for (let y = 0; y < height; y++) {
		const v = ((y + 0.5) / height) * texture.height - 0.5;
		const y0 = Math.floor(v);
		for (let x = 0; x < width; x++) {
			const u = ((x + 0.5) / width) * texture.width - 0.5;
			const x0 = Math.floor(u);
			sample.fill(0);
			for (let k = 0; k < 4; k++) {
				const weight = (k & 1 ? u - x0 : 1 - u + x0) * (k >> 1 ? v - y0 : 1 - v + y0);
				const at = (clamp(y0 + (k >> 1), texture.height) * texture.width + clamp(x0 + (k & 1), texture.width)) * size;
				sample[3] += (weight * pixels[at + alphaAt]) / 255;
				if (!colour) for (let c = 0; c < 3; c++) sample[c] += weight * pixels[at + c];
			}
			const alpha = sample[3];
			if (alpha === 0) continue;
			const o = (y * width + x) * 3;
			for (let c = 0; c < 3; c++) out[o + c] = out[o + c] * (1 - alpha) + (colour ? colour[c] : sample[c]) * alpha;
		}
	}
}
