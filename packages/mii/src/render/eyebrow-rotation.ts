/**
 * Vertical offset of the displayed eyebrow, in frame pixels, from the eyebrow's rotation.
 *
 * Fitted to the mean residual (measured minus model) of 591 eyebrow cases across 203 corpus
 * designs and rotations 0-11, measured with brow-colour twins. Held out by design, a linear
 * rotation term lowers the median absolute residual from about 13.0 to 10.1 px and the p90 from
 * about 35 to 25 px. After the term, the residual medians by rotation sit between -4 and +5 px.
 * The spread that remains is design, style and scale variation, not rotation.
 *
 * offset = 22.10 - 5.15 * rotation
 *
 * See docs/placement.md.
 */
export const EYEBROW_ROTATION_INTERCEPT = 22.1;
export const EYEBROW_ROTATION_SLOPE = -5.15;

export function eyebrowRotationOffset(rotation: number): number {
	return EYEBROW_ROTATION_INTERCEPT + EYEBROW_ROTATION_SLOPE * rotation;
}
