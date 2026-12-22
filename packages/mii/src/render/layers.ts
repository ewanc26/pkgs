/**
 * Colouring of face-feature textures.
 *
 * A four-byte feature texture does not hold finished colours. Each channel is a
 * layer: alpha is the coverage of the whole feature, and red, green and blue are
 * masks for regions that take their own colour (an eye's white and its iris, for
 * example). This module blends caller-supplied colours through those masks. The
 * palette colours themselves are not known from any source this package may use,
 * so they are always passed in.
 *
 * Which channel means what was read off the maintainer's own FFLResHigh.dat and
 * is documented in docs/ffra.md; only the eye recipe has been checked against a
 * reference render.
 */

import type { DecodedTexture } from './texture.js';

export type Rgb = readonly [number, number, number];

export interface LayerColours {
	/** Colour wherever the feature covers (alpha), before any layer is blended in. */
	base: Rgb;
	/** Colour blended in by the red, green and blue channels, when given. */
	red?: Rgb;
	green?: Rgb;
	blue?: Rgb;
}

/** Blends a four-byte texture into RGBA8: base colour with alpha, then each layer by its mask. */
export function colourLayers(texture: DecodedTexture, colours: LayerColours): Uint8Array {
	if (texture.bytesPerElement !== 4) throw new RangeError('colourLayers needs a four-byte texture');
	const count = texture.width * texture.height;
	const out = new Uint8Array(count * 4);
	const layers: Array<[number, Rgb | undefined]> = [
		[0, colours.red],
		[1, colours.green],
		[2, colours.blue]
	];
	for (let i = 0; i < count; i++) {
		const rgb = [colours.base[0], colours.base[1], colours.base[2]];
		for (const [channel, colour] of layers) {
			if (!colour) continue;
			const mask = texture.pixels[i * 4 + channel] / 255;
			for (let c = 0; c < 3; c++) rgb[c] += (colour[c] - rgb[c]) * mask;
		}
		out[i * 4] = Math.round(rgb[0]);
		out[i * 4 + 1] = Math.round(rgb[1]);
		out[i * 4 + 2] = Math.round(rgb[2]);
		out[i * 4 + 3] = texture.pixels[i * 4 + 3];
	}
	return out;
}

/**
 * A feature drawn in a single colour. The mask value is the alpha: the first byte of
 * a one- or two-byte texture, the alpha channel of a four-byte one.
 */
export function tintMask(texture: DecodedTexture, colour: Rgb): Uint8Array {
	const bpe = texture.bytesPerElement;
	const offset = bpe === 4 ? 3 : 0;
	const count = texture.width * texture.height;
	const out = new Uint8Array(count * 4);
	for (let i = 0; i < count; i++) {
		out[i * 4] = colour[0];
		out[i * 4 + 1] = colour[1];
		out[i * 4 + 2] = colour[2];
		out[i * 4 + 3] = texture.pixels[i * bpe + offset];
	}
	return out;
}
