// Per-faceline vertical correction (frame px) for eye textures. Each value is the mean residual
// (measured minus model, with the rotation and style terms applied) across the Mii designs that
// have that faceline, so adding it moves the model onto the measured eye row.
// Measured on 158 designs (537 eye cases) from the corpus, with eye-colour twins for the readings.
// Held out by design: median error 7.9 -> 5.2 px, p90 18.1 -> 12.3 px. Fitted on one set and tested
// on another: median 7.5 -> 4.6 px, p90 16.9 -> 11.7 px. A faceline correction, not a full model:
// the residual spread is still large. See docs/placement.md.
export const EYE_FACELINE_CORRECTION: Readonly<Record<number, number>> = {
	0: -1.6,
	1: -3.5,
	2: -19.0,
	3: -1.6,
	4: -4.3,
	5: -3.0,
	6: -18.1,
	7: -17.2,
	8: -11.5,
	9: 7.5,
	10: -12.6,
	11: -14.0,
};
