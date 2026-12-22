/**
 * Decoding of one face-library texture to pixels.
 *
 * Everything here was worked out from the maintainer's own FFLRes archives and
 * checked against all four of them (see docs/ffra.md): the texture trailer's
 * byte 9 selects the element size, and the stored surface is padded to a
 * 128-byte pitch and a 16-row height. Only the first (largest) mip level is
 * decoded; where the later levels start is not worked out yet.
 */

import { detile2dThin1 } from './detile.js';
import { textureTrailer, type TextureTrailer } from './archive.js';

/** Element size by trailer byte 9. 0 = 1 byte, 1 = 2 bytes, 2 = 4 bytes. */
const ELEMENT_BYTES = [1, 2, 4] as const;

export interface TextureLayout {
	width: number;
	height: number;
	bytesPerElement: 1 | 2 | 4;
	/** Stored row length in elements (rows are padded to 128 bytes). */
	pitch: number;
	/** Stored row count (padded to a multiple of 16). */
	paddedHeight: number;
	/** Bytes of the first mip level as stored. */
	levelBytes: number;
	/**
	 * True for the 8x8, 256-byte stand-ins that fill unused slots. They are four
	 * bytes per pixel and unpadded whatever byte 9 says.
	 */
	placeholder: boolean;
}

const align = (value: number, to: number): number => Math.ceil(value / to) * to;

/** The stored layout of a texture, or `undefined` when byte 9 is not a known selector. */
export function textureLayout(trailer: TextureTrailer, inflatedLength: number): TextureLayout | undefined {
	const levelBytes = trailer.baseLevelSize || inflatedLength - 12;
	if (trailer.width === 8 && trailer.height === 8 && levelBytes === 256) {
		return { width: 8, height: 8, bytesPerElement: 4, pitch: 8, paddedHeight: 8, levelBytes, placeholder: true };
	}
	const bytesPerElement = ELEMENT_BYTES[trailer.extra[0]];
	if (bytesPerElement === undefined) return undefined;
	const pitch = align(trailer.width * bytesPerElement, 128) / bytesPerElement;
	const paddedHeight = align(trailer.height, 16);
	return { width: trailer.width, height: trailer.height, bytesPerElement, pitch, paddedHeight, levelBytes, placeholder: false };
}

export interface DecodedTexture {
	width: number;
	height: number;
	bytesPerElement: 1 | 2 | 4;
	/** `width * height * bytesPerElement` bytes, rows tightly packed, padding removed. */
	pixels: Uint8Array;
	placeholder: boolean;
	/** How many sizes of this texture the library stores, this one included; 1 when not given. */
	levels?: number;
}

/** De-tiles the first mip level of an inflated texture record. */
export function decodeTexture(inflated: Uint8Array): DecodedTexture | undefined {
	const trailer = textureTrailer(inflated);
	if (!trailer) return undefined;
	const layout = textureLayout(trailer, inflated.length);
	if (!layout || layout.levelBytes > inflated.length - 12) return undefined;
	// The stored level must be able to hold the whole padded surface.
	if (layout.levelBytes < layout.pitch * layout.paddedHeight * layout.bytesPerElement) return undefined;
	const { bytesPerElement: bpe, width, height } = layout;
	const level = inflated.subarray(0, layout.levelBytes);
	const surface = layout.placeholder
		? detile2dThin1(level, { width, height, bytesPerElement: bpe })
		: detile2dThin1(level, { width, height, bytesPerElement: bpe, pitch: layout.pitch, paddedHeight: layout.paddedHeight });
	const pixels = new Uint8Array(width * height * bpe);
	for (let y = 0; y < height; y++) {
		const from = y * surface.pitch * bpe;
		pixels.set(surface.pixels.subarray(from, from + width * bpe), y * width * bpe);
	}
	return { width, height, bytesPerElement: bpe, pixels, placeholder: layout.placeholder, levels: Math.max(1, trailer.mipCount) };
}

/**
 * Expands to RGBA8 for display. One-byte textures become grey with full alpha;
 * two-byte ones are read as (value, alpha), which fits what the glasses and mask
 * textures look like but is an inference, not a documented fact.
 */
export function toRgba(texture: DecodedTexture): Uint8Array {
	const count = texture.width * texture.height;
	const out = new Uint8Array(count * 4);
	const src = texture.pixels;
	for (let i = 0; i < count; i++) {
		if (texture.bytesPerElement === 4) out.set(src.subarray(i * 4, i * 4 + 4), i * 4);
		else if (texture.bytesPerElement === 2) out.set([src[i * 2], src[i * 2], src[i * 2], src[i * 2 + 1]], i * 4);
		else out.set([src[i], src[i], src[i], 255], i * 4);
	}
	return out;
}
