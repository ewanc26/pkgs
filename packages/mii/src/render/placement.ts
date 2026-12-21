/**
 * Where feature textures land in a frontal render of the face.
 *
 * Fitted, not derived from any source: each constant below comes from comparing a
 * feature's texture with where that feature appears in reference renders of 50
 * other Miis (the face-feature layer only, 512 pixels wide, the "face" camera,
 * normal expression). See docs/placement.md for the corpus, the method and the
 * residuals. The frame is that render's, in pixels; it is not texture space.
 *
 * Established: the size factor of eyes, eyebrows and mouths, and the vertical
 * position of all three. Not established, so not provided: how far apart the two
 * eyes and eyebrows sit (xSpacing), rotation, and the effect of yScale.
 */

export type PlacedPart = 'eyes' | 'eyebrows' | 'mouth';

/** Width of the reference renders, and so of the frame the numbers below are in. */
export const FRAME_SIZE = 512;

/** The face's centre line in that frame; mouths sit on it and eyes and brows are symmetric about it. */
export const FACE_CENTRE_X = FRAME_SIZE / 2;

/**
 * How many frame pixels one texture pixel covers, for a part's `scale` (0-8). Eye and
 * mouth textures are drawn at 0.5 + 0.2 * scale; eyebrow textures have twice the
 * resolution, so they are drawn at half that.
 */
export function featureScale(part: PlacedPart, scale: number): number {
	const base = 0.5 + 0.2 * scale;
	return part === 'eyebrows' ? base / 2 : base;
}

const ORIGIN_Y: Record<PlacedPart, { at0: number; perStep: number }> = {
	eyes: { at0: 146.92, perStep: 8.618 },
	eyebrows: { at0: 131.39, perStep: 8.612 },
	mouth: { at0: 233.67, perStep: 8.646 }
};

/**
 * The frame y of a feature texture's own centre for a given `yPosition`. Fitted on
 * yPosition 7-15; values outside that range are extrapolated along the same line.
 */
export function featureOriginY(part: PlacedPart, yPosition: number): number {
	const line = ORIGIN_Y[part];
	return line.at0 + line.perStep * yPosition;
}

const ORIGIN_SPACING: Record<'eyes' | 'eyebrows', { at0: number; perStep: number }> = {
	eyes: { at0: 49.53, perStep: 7.122 },
	eyebrows: { at0: 46.78, perStep: 7.127 }
};

/**
 * How far each eye or eyebrow texture's own centre sits from the face's centre line, for an
 * `xSpacing`. The left-hand copy is drawn as stored at `FACE_CENTRE_X - spacing` and the
 * right-hand copy mirrored at `FACE_CENTRE_X + spacing`.
 *
 * Fitted from a controlled series (one Mii, xSpacing 0-12, everything else fixed), so the
 * intercepts are only measured at scale 4; the slope is about 7.1 px per step for both.
 * Whether the spacing itself scales with the part's `scale` is not established.
 */
export function featureOriginSpacing(part: 'eyes' | 'eyebrows', xSpacing: number): number {
	const line = ORIGIN_SPACING[part];
	return line.at0 + line.perStep * xSpacing;
}
