import {
	colourLayers,
	decodeTexture,
	inflateRecord,
	textureIndex,
	tintMask,
	type Archive,
	type DecodedTexture,
	type Rgb,
	type TexturePart
} from '@ewanc26/mii/render';
import type { Mii } from '@ewanc26/mii';
import { EYES, HAIR, MOUTH, hexOf } from '../preview/palette.ts';

/** One decoded, coloured feature ready to draw. */
export interface FeatureImage {
	part: TexturePart;
	style: number;
	width: number;
	height: number;
	rgba: Uint8Array;
}

/** Colours to draw features in. */
export interface Tints {
	iris: Rgb;
	brow: Rgb;
	lip: Rgb;
}

const INK: Rgb = [20, 20, 20];
const WHITE: Rgb = [255, 255, 255];

const rgb = (hex: string): Rgb => {
	const n = parseInt(hex.slice(1), 16);
	return [n >> 16, (n >> 8) & 255, n & 255];
};

/** A Mii's own colour choices, from the package's palettes: the face library holds no colours. */
export const tintsOf = (mii: Mii): Tints => ({
	iris: rgb(hexOf(EYES, mii.eyes.colour)),
	brow: rgb(hexOf(HAIR, mii.eyebrows.colour)),
	lip: rgb(hexOf(MOUTH, mii.mouth.colour))
});

/** Decodes one feature's texture from the user's archive and colours it, or undefined if it has none. */
export async function featureImage(archive: Archive, part: TexturePart, style: number, tints: Tints): Promise<FeatureImage | undefined> {
	const slot = textureIndex(part, style);
	const record = slot === undefined ? undefined : archive.textures[slot];
	if (!record || record.compressedSize === 0) return undefined;
	const inflated = await inflateRecord(archive, record);
	const texture = inflated && decodeTexture(inflated);
	if (!texture || texture.placeholder) return undefined;
	return { part, style, width: texture.width, height: texture.height, rgba: colourise(texture, part, tints) };
}

function colourise(texture: DecodedTexture, part: TexturePart, tints: Tints): Uint8Array {
	if (part === 'eyes') return colourLayers(texture, { base: INK, green: WHITE, blue: tints.iris });
	// A mouth's masks are the lower lip, the upper lip and the teeth; the rest of it is ink.
	if (part === 'mouth' && texture.bytesPerElement === 4)
		return colourLayers(texture, { base: INK, red: tints.lip, green: tints.lip.map((v) => v * 0.68) as unknown as Rgb, blue: WHITE });
	return tintMask(texture, part === 'eyebrows' ? tints.brow : INK);
}
