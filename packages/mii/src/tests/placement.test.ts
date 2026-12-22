import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FACE_CENTRE_X, FRAME_SIZE, featureOriginSpacing, featureOriginY, featureScale } from '../render/index.js';

const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('featureScale: 0.5 + 0.2 per step for eyes and mouths, half that for eyebrows', () => {
	// Ratios measured in reference renders: scale 1..8 gave about 0.70, 0.90, 1.09, 1.29, 1.49, 1.69, 1.91, 2.07.
	close(featureScale('mouth', 1), 0.7, 1e-9);
	close(featureScale('mouth', 4), 1.3, 1e-9);
	close(featureScale('eyes', 8), 2.1, 1e-9);
	close(featureScale('eyebrows', 4), 0.65, 1e-9);
	close(featureScale('eyebrows', 3), 0.55, 1e-9);
});

test('featureOriginY: about 8.6 frame pixels per yPosition step, calibrated to the displayed render', () => {
	// Displayed-frame values: mouth 13 -> 361.5 (+15.5 px), eyes 13 -> 277.9 (+19 px),
	// eyebrows 10 -> 237.5 (+20 px median). See docs/placement.md.
	close(featureOriginY('mouth', 13), 361.5, 1);
	close(featureOriginY('eyes', 13), 277.9, 1);
	close(featureOriginY('eyebrows', 10), 237.5, 1);
	for (const part of ['eyes', 'eyebrows', 'mouth'] as const) {
		const step = featureOriginY(part, 11) - featureOriginY(part, 10);
		assert.ok(step > 8.5 && step < 8.7, `${part}: ${step}`);
	}
});

test('the frame is 512 wide with the face centre line in the middle', () => {
	assert.equal(FRAME_SIZE, 512);
	assert.equal(FACE_CENTRE_X, 256);
});

test('featureOriginSpacing moves 7.125 px per step and anchors the inner edge on the centre line at 0', () => {
	close(featureOriginSpacing(1, 0.65, 144) - featureOriginSpacing(0, 0.65, 144), 7.125, 1e-9);
	close(featureOriginSpacing(0, 1.3, 76) - 1.3 * 38, 0, 1e-9);
});

test('featureOriginY: eye rotation and scale offset, reference rotation 4', () => {
	// Fitted model (docs/placement.md): rotation 4 is the reference, so scale 0 gives about 0.2 px.
	close(featureOriginY('eyes', 12, { scale: 0, rotation: 4 }), featureOriginY('eyes', 12) + 0.2067, 1e-6);
	// Measured on the third Mii at scale 4: rotation 0 gave +28.6 px and rotation 7 gave -12.7 px.
	close(featureOriginY('eyes', 12, { scale: 4, rotation: 0 }) - featureOriginY('eyes', 12), 28.6, 2);
	close(featureOriginY('eyes', 12, { scale: 4, rotation: 7 }) - featureOriginY('eyes', 12), -12.7, 2);
	// Mouths and brows ignore the eye term.
	close(featureOriginY('mouth', 12, { scale: 4, rotation: 0 }), featureOriginY('mouth', 12), 1e-9);
});

test('featureOriginSpacing reproduces the controlled eyebrow series to a pixel', () => {
	// box-centre half-distances measured at xSpacing 0 and 12, plus the 2.5 px texture offset at scale 0.65
	const offset = 0.65 * 2.5;
	close(featureOriginSpacing(0, 0.65, 144) - offset, 45.0, 1.5);
	close(featureOriginSpacing(12, 0.65, 144) - offset, 130.5, 1.5);
});

test('featureOriginY: per-style eye correction applies only when a style is given', () => {
	const base = featureOriginY('eyes', 12, { scale: 4, rotation: 4 });
	close(featureOriginY('eyes', 12, { scale: 4, rotation: 4, style: 8 }) - base, 8.6, 1e-9);
	close(featureOriginY('eyes', 12, { scale: 4, rotation: 4, style: 999 }) - base, 0, 1e-9);
	close(featureOriginY('eyes', 12, { scale: 4, rotation: 4 }) - base, 0, 1e-9);
});

test('featureOriginY: faceline correction applies to eyes only, and to the measured value per shape', () => {
	const base = featureOriginY('eyes', 12, { scale: 4, rotation: 4 });
	// Shape 2 (measured mean residual -19.0 px) pulls the eye up; shape 9 (+7.5 px) pushes it down.
	close(featureOriginY('eyes', 12, { scale: 4, rotation: 4, faceShape: 2 }) - base, -19.0, 1e-9);
	close(featureOriginY('eyes', 12, { scale: 4, rotation: 4, faceShape: 9 }) - base, 7.5, 1e-9);
	// Unknown shape and absent shape add nothing.
	close(featureOriginY('eyes', 12, { scale: 4, rotation: 4, faceShape: 99 }) - base, 0, 1e-9);
	close(featureOriginY('eyes', 12, { scale: 4, rotation: 4 }) - base, 0, 1e-9);
	// The eye faceline term does not touch eyebrows or mouths.
	close(featureOriginY('mouth', 12, { scale: 4, rotation: 4, faceShape: 2 }), featureOriginY('mouth', 12), 1e-9);
});

test('featureOriginY: eyebrow faceline correction adds per shape on top of the rotation term', () => {
	const base = featureOriginY('eyebrows', 10, undefined, { rotation: 4 });
	// Shape 9 (+16.9 px shrunk mean) pushes the brow down; shape 2 (-5.51 px) pulls it up.
	close(featureOriginY('eyebrows', 10, undefined, { rotation: 4, faceShape: 9 }) - base, 16.9, 1e-9);
	close(featureOriginY('eyebrows', 10, undefined, { rotation: 4, faceShape: 2 }) - base, -5.51, 1e-9);
	// Unknown shape and absent shape add nothing.
	close(featureOriginY('eyebrows', 10, undefined, { rotation: 4, faceShape: 99 }) - base, 0, 1e-9);
	close(featureOriginY('eyebrows', 10, undefined, { rotation: 4 }) - base, 0, 1e-9);
});

test('featureOriginY: eyebrow rotation term is linear in rotation and applies to eyebrows only', () => {
	const base = featureOriginY('eyebrows', 10);
	// offset = 22.10 - 5.15 * rotation (fitted on 591 eyebrow cases across 203 designs)
	close(featureOriginY('eyebrows', 10, undefined, { rotation: 0 }) - base, 22.1, 1e-9);
	close(featureOriginY('eyebrows', 10, undefined, { rotation: 6 }) - base, 22.1 - 5.15 * 6, 1e-9);
	close(featureOriginY('eyebrows', 10, undefined, { rotation: 11 }) - base, 22.1 - 5.15 * 11, 1e-9);
	// Without a rotation, the eyebrow row is unchanged, so existing callers keep their output.
	close(featureOriginY('eyebrows', 10), base, 1e-9);
	// The eyebrow term does not touch eyes or mouths.
	close(featureOriginY('eyes', 12, undefined, { rotation: 6 }), featureOriginY('eyes', 12), 1e-9);
	close(featureOriginY('mouth', 12, undefined, { rotation: 6 }), featureOriginY('mouth', 12), 1e-9);
});
