/**
 * Vertical offset of the displayed eye, in frame pixels, from the eye's scale and rotation.
 *
 * Fitted to displayed renders of one Mii (style 2, yScale 3, rotations 0-7, scales 0-6) and
 * checked on two other Miis at rotations 2 and 6 (RMS 1.5 px). Rotation 4 is the reference:
 * the calibrated eye row in `placement.ts` was fitted on rotation-4 eyes, so this term is
 * about 0 there. Style is not modelled here. See docs/placement.md.
 *
 * With d = rotation - 4:
 *   offset = 0.2067 + 0.4161*s - 2.8184*d - 0.7948*s*d + 0.0312*d^2 + 0.0519*s*d^2
 */
export function eyeRotationOffset(scale: number, rotation: number): number {
	const d = rotation - 4;
	return 0.2067 + 0.4161 * scale - 2.8184 * d - 0.7948 * scale * d + 0.0312 * d * d + 0.0519 * scale * d * d;
}
