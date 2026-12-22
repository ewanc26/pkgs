// Per-faceline vertical correction (frame px) for eyebrow textures, applied on top of the
// rotation term. Each value is the shrunk mean residual (measured minus model, with the rotation
// term applied) across the Mii designs that have that faceline. Shrinkage toward the overall mean
// is 5 pseudo-designs, chosen by 5-fold held-out-design CV.
// Fitted on 165 corpus designs at brow rotations 0-2 (495 cases). Held out by design: median 8.8 ->
// 4.0-4.2 px, p90 16.6 -> 9.2 px (wired term vs faceline lookup). On fresh measurements (same designs,
// rotations 3-5): median 6.5 -> 5.9 px, p90 14.3 -> 11.2 px. The fresh gain is real but smaller.
// See docs/placement.md.
export const EYEBROW_FACELINE_CORRECTION: Readonly<Record<number, number>> = {
	0: 8.41,
	1: 10.21,
	2: -5.51,
	3: 13.08,
	4: 9.25,
	5: 12.13,
	6: -4.04,
	7: -3,
	8: 1.47,
	9: 16.9,
	10: 5.68,
	11: 3.63,
};
