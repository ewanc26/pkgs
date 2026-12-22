import { EYE_FACELINE_CORRECTION } from '../data/eye-faceline-correction.js';
import { EYE_STYLE_CORRECTION } from '../data/eye-style-correction.js';
import { EYEBROW_FACELINE_CORRECTION } from '../data/eyebrow-faceline-correction.js';
import { eyeRotationOffset } from './eye-rotation.js';
import { eyebrowRotationOffset } from './eyebrow-rotation.js';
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
	// eyes: displayed-frame offset of +19 px (controlled yPosition 12-18 sweep, slope 8.4 px/step).
	// eyebrows: displayed-frame median offset of +20 px (normal-frame template fit; wider spread).
	eyes: { at0: 165.92, perStep: 8.618 },
	eyebrows: { at0: 151.39, perStep: 8.612 },
	// mouth: displayed-frame offset of about +15.5 px (visual reads at yPosition 6 and 12, and one check at 13).
	mouth: { at0: 249.17, perStep: 8.646 }
};

/**
 * The frame y of a feature texture's own centre for a given `yPosition`. Fitted on
 * yPosition 7-15; values outside that range are extrapolated along the same line.
 */
export function featureOriginY(
	part: PlacedPart,
	yPosition: number,
	eye?: { scale: number; rotation: number; style?: number; faceShape?: number },
	eyebrow?: { rotation: number; faceShape?: number },
): number {
	const line = ORIGIN_Y[part];
	let correction = 0;
	if (part === 'eyes' && eye) {
		correction = eyeRotationOffset(eye.scale, eye.rotation)
			+ (eye.style !== undefined ? (EYE_STYLE_CORRECTION[eye.style] ?? 0) : 0)
			+ (eye.faceShape !== undefined ? (EYE_FACELINE_CORRECTION[eye.faceShape] ?? 0) : 0);
	} else if (part === 'eyebrows' && eyebrow) {
		correction = eyebrowRotationOffset(eyebrow.rotation)
			+ (eyebrow.faceShape !== undefined ? (EYEBROW_FACELINE_CORRECTION[eyebrow.faceShape] ?? 0) : 0);
	}
	return line.at0 + line.perStep * yPosition + correction;
}

/** Frame pixels the inner edge of an eye or eyebrow moves outward for each step of `xSpacing`. */
export const SPACING_STEP = 7.125;

/**
 * How far an eye or eyebrow texture's own centre sits from the face's centre line. The
 * texture's inner edge is anchored on the centre line at `xSpacing` 0 and moves outward
 * by {@link SPACING_STEP} per step, so the centre is that far plus half the drawn width
 * (`featureScale(...) * textureWidth / 2`), which is why smaller parts sit closer in.
 *
 * The left-hand copy is drawn as stored at `FACE_CENTRE_X - spacing` and the right-hand
 * copy mirrored at `FACE_CENTRE_X + spacing`.
 */
export function featureOriginSpacing(xSpacing: number, scaleFactor: number, textureWidth: number): number {
	return SPACING_STEP * xSpacing + (scaleFactor * textureWidth) / 2;
}
