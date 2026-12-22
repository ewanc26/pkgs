/**
 * Facial expressions, measured by comparing the reference renderer's face mask in each
 * expression with ours under every eye and mouth texture, angle and position (see
 * docs/expressions.md). Index order is the reference's.
 */

/** How a swapped-in eye is tilted, on top of the Mii's own rotation. */
export type EyeTilt = 'own' | 'open' | 'shut';

export interface ExpressionLook {
	name: string;
	/** Texture slot for each eye, in mask-quad order (right of the picture, then left); undefined keeps the Mii's own. */
	eyes: readonly [number | undefined, number | undefined];
	/** `own` adds the style's built-in tilt; `open` twice it; `shut` twice it less one step. */
	tilt: EyeTilt;
	/** Rotation steps added to both eyes and both eyebrows. */
	turn: number;
	/** Eyebrow position steps; negative is up. */
	browRise: number;
	/** Texture slot for the mouth; undefined keeps the Mii's own. */
	mouth?: number;
}

const SMILE_EYE = 195;
const SURPRISE_EYE = 196;
const SHUT_EYE = 135 + 26;
const WINK_EYE = 135 + 47;
const OPEN_MOUTH = 292;
const ANGRY_MOUTH = 256 + 10;
const SAD_MOUTH = 256 + 12;
const WINK_MOUTH = 256 + 19;

const base: ExpressionLook[] = [
	{ name: 'Normal', eyes: [undefined, undefined], tilt: 'own', turn: 0, browRise: 0 },
	{ name: 'Smile', eyes: [SMILE_EYE, SMILE_EYE], tilt: 'open', turn: 0, browRise: 0 },
	{ name: 'Anger', eyes: [undefined, undefined], tilt: 'own', turn: 2, browRise: 0, mouth: ANGRY_MOUTH },
	{ name: 'Sorrow', eyes: [undefined, undefined], tilt: 'own', turn: -2, browRise: 0, mouth: SAD_MOUTH },
	{ name: 'Surprise', eyes: [SURPRISE_EYE, SURPRISE_EYE], tilt: 'open', turn: 0, browRise: -2 },
	{ name: 'Blink', eyes: [SHUT_EYE, SHUT_EYE], tilt: 'shut', turn: 0, browRise: 0 }
];
const wink = (side: 0 | 1, name: string, mouth?: number): ExpressionLook => ({
	name,
	eyes: side === 0 ? [undefined, WINK_EYE] : [WINK_EYE, undefined],
	tilt: 'shut',
	turn: 0,
	browRise: 0,
	mouth
});

export const EXPRESSIONS: readonly ExpressionLook[] = [
	...base,
	{ ...base[0], name: 'Open mouth', mouth: OPEN_MOUTH },
	...base.slice(1).map((look) => ({ ...look, name: `${look.name}, mouth open`, mouth: OPEN_MOUTH })),
	wink(0, 'Wink (left of picture)'),
	wink(1, 'Wink (right of picture)'),
	wink(0, 'Wink (left of picture), mouth open', OPEN_MOUTH),
	wink(1, 'Wink (right of picture), mouth open', OPEN_MOUTH),
	wink(0, 'Wink (left of picture), grin', WINK_MOUTH),
	wink(1, 'Wink (right of picture), grin', WINK_MOUTH),
	{ name: 'Frustrated', eyes: [WINK_EYE, WINK_EYE], tilt: 'shut', turn: 0, browRise: 0, mouth: SAD_MOUTH }
];
