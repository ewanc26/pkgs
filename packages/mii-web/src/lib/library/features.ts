import {
	colourLayers,
	decodeTexture,
	inflateRecord,
	textureIndex,
	tintMask,
	type Archive,
	type Rgb,
	type TexturePart
} from '@ewanc26/mii/render';

/** One decoded, coloured feature ready to draw. */
export interface FeatureImage {
	part: TexturePart;
	style: number;
	width: number;
	height: number;
	rgba: Uint8Array;
}

/**
 * Stand-in colours. The real palettes are not in the face library and no source this
 * project may use documents them, so previews use these and say so.
 */
export const STAND_IN: { ink: Rgb; sclera: Rgb; iris: Rgb; brow: Rgb } = {
	ink: [20, 20, 20],
	sclera: [255, 255, 255],
	iris: [90, 110, 150],
	brow: [90, 60, 40]
};

/** Decodes one feature's texture from the user's archive and colours it, or undefined if it has none. */
export async function featureImage(archive: Archive, part: TexturePart, style: number): Promise<FeatureImage | undefined> {
	const slot = textureIndex(part, style);
	const record = slot === undefined ? undefined : archive.textures[slot];
	if (!record || record.compressedSize === 0) return undefined;
	const inflated = await inflateRecord(archive, record);
	const texture = inflated && decodeTexture(inflated);
	if (!texture || texture.placeholder) return undefined;
	const rgba =
		part === 'eyes'
			? colourLayers(texture, { base: STAND_IN.ink, green: STAND_IN.sclera, blue: STAND_IN.iris })
			: tintMask(texture, part === 'eyebrows' ? STAND_IN.brow : STAND_IN.ink);
	return { part, style, width: texture.width, height: texture.height, rgba };
}
