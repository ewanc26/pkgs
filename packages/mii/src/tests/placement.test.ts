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

test('featureOriginSpacing reproduces the controlled eyebrow series to a pixel', () => {
	// box-centre half-distances measured at xSpacing 0 and 12, plus the 2.5 px texture offset at scale 0.65
	const offset = 0.65 * 2.5;
	close(featureOriginSpacing(0, 0.65, 144) - offset, 45.0, 1.5);
	close(featureOriginSpacing(12, 0.65, 144) - offset, 130.5, 1.5);
});

test('featureOriginY: eye style corrections apply to eyes only, with 0 for unmeasured styles', () => {
	// Style 44 measured 13.9 px above the model row, so its correction moves the eye down by 13.9.
	close(featureOriginY('eyes', 12, 44), featureOriginY('eyes', 12) + 13.9, 0.05);
	// Style 10 measured 15.8 px above the model row, so its correction moves the eye down by 15.8.
	close(featureOriginY('eyes', 12, 10), featureOriginY('eyes', 12) + 15.8, 0.05);
	// Style 0 is one of the styles that failed to measure, so it is uncorrected.
	close(featureOriginY('eyes', 12, 0), featureOriginY('eyes', 12), 1e-9);
	// Eyebrows and mouths ignore the eye style.
	close(featureOriginY('mouth', 12, 44), featureOriginY('mouth', 12), 1e-9);
	close(featureOriginY('eyebrows', 10, 44), featureOriginY('eyebrows', 10), 1e-9);
});
