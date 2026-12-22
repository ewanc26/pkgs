/**
 * The face mask: a square texture carrying the eyes, eyebrows, mouth, mustache and mole,
 * which the face mesh then wraps around the head.
 *
 * Placement is in {@link maskQuads}; {@link composeMask} draws it from a face library the
 * caller supplies. The numbers are measured (docs/mask.md).
 */
import {
	EYE,
	EYEBROW,
	EYEBROW_REST,
	EYE_REST,
	MASK_CENTRE,
	MASK_UNITS,
	MOLE,
	MOUTH,
	MUSTACHE,
	ROTATION_STEP,
	SPACING_STEP,
	STRETCH,
	Y_STEP
} from '../data/mask-layout.js';
import { EYE_COLOURS, HAIR_COLOURS, MOLE_COLOUR, MOUTH_COLOURS, UPPER_LIP_COLOURS } from '../data/palette.js';
import { EXPRESSIONS } from '../data/expressions.js';
import type { Mii } from '../model/types.js';
import { inflateRecord, type Archive } from './archive.js';
import type { Rgb } from './layers.js';
import { MOLE_TEXTURE, textureIndex } from './parts.js';
import { halvings, sample, type Image } from './sample.js';
import { decodeTexture } from './texture.js';

export type MaskPart = 'eyes' | 'eyebrows' | 'mouth' | 'mustache' | 'mole';

/** A texture drawn on the mask as a parallelogram, in mask units (64 across). */
export interface MaskQuad {
	part: MaskPart;
	/** Slot in the face library's texture table. */
	texture: number;
	centre: readonly [number, number];
	/** From the texture's left edge to its right edge. Points left where the copy is mirrored. */
	across: readonly [number, number];
	/** From its top edge to its bottom edge. */
	down: readonly [number, number];
}

/** An expression's turn never takes a rotation past the setting's own range. */
const clampTurn = (part: 'eyes' | 'eyebrows', rotation: number): number => Math.min(Math.max(rotation, 0), part === 'eyes' ? 7 : 11);

/** How much a part grows with its size setting. */
const sizeFactor = (scale: number): number => 0.5 + 0.2 * scale;
/** How much a part's height is scaled by its thickness setting; 3 is neutral. */
const heightFactor = (yScale: number | undefined): number => 0.64 + 0.12 * (yScale ?? 3);

/** An eye or eyebrow and its mirror image: rectangles hinged where their inner edges meet the spacing line. */
function pair(part: MaskPart, texture: number, spacing: number, y: number, width: number, height: number, degrees: number): MaskQuad[] {
	const angle = (degrees * Math.PI) / 180;
	const across = [width * Math.cos(angle), width * Math.sin(angle) * STRETCH] as const;
	const down = [-height * Math.sin(angle), height * Math.cos(angle) * STRETCH] as const;
	const x = MASK_CENTRE - SPACING_STEP * spacing;
	const centre = [x - across[0] / 2, y - across[1] / 2] as const;
	const mirror = 2 * MASK_CENTRE;
	return [
		{ part, texture, centre: [mirror - centre[0], centre[1]], across: [-across[0], across[1]], down: [-down[0], down[1]] },
		// Where they overlap, the one on the left of the picture is on top.
		{ part, texture, centre, across, down }
	];
}

/** The mask's features in drawing order, bottom first. Styles with no texture are left out. */
export function maskQuads(mii: Mii, expression = 0): MaskQuad[] {
	const look = EXPRESSIONS[expression] ?? EXPRESSIONS[0];
	const quads: MaskQuad[] = [];
	const { eyes, eyebrows, mouth, facialHair, mole } = mii;

	if (mole.enabled) {
		const size = sizeFactor(mole.scale);
		quads.push({
			part: 'mole',
			texture: MOLE_TEXTURE,
			centre: [MOLE.x + MOLE.xStep * mole.xPosition, MOLE.y + Y_STEP * mole.yPosition],
			across: [MOLE.width * size, 0],
			down: [0, MOLE.height * size]
		});
	}

	for (const [part, face, layout, rest] of [
		['eyes', eyes, EYE, EYE_REST],
		['eyebrows', eyebrows, EYEBROW, EYEBROW_REST]
	] as const) {
		const texture = textureIndex(part, face.style);
		if (texture === undefined) continue;
		const size = sizeFactor(face.scale);
		const own = rest[face.style] ?? 0;
		// A swapped-in eye's extra tilt is a change to the rotation setting itself, so it is clamped with it.
		const extra = part === 'eyes' ? { own: 0, open: own, shut: own - 1 }[look.tilt] : 0;
		const quadsOf = pair(
			part,
			texture,
			face.xSpacing,
			layout.y + Y_STEP * (face.yPosition + (part === 'eyebrows' ? look.browRise : 0)),
			layout.width * size,
			layout.height * size * heightFactor(face.yScale),
			(clampTurn(part, face.rotation + look.turn + extra) - layout.neutral + own) * ROTATION_STEP
		);
		if (part === 'eyes') quadsOf.forEach((quad, i) => (quad.texture = look.eyes[i] ?? quad.texture));
		quads.push(...quadsOf);
	}

	const mouthTexture = look.mouth ?? textureIndex('mouth', mouth.style);
	if (mouthTexture !== undefined) {
		const size = sizeFactor(mouth.scale);
		quads.push({
			part: 'mouth',
			texture: mouthTexture,
			centre: [MASK_CENTRE, MOUTH.y + Y_STEP * mouth.yPosition],
			across: [MOUTH.width * size, 0],
			down: [0, MOUTH.height * size * heightFactor(mouth.yScale)]
		});
	}

	const mustache = textureIndex('mustache', facialHair.mustache);
	if (mustache !== undefined) {
		const size = sizeFactor(facialHair.scale);
		const width = MUSTACHE.width * size;
		const y = MUSTACHE.y + Y_STEP * facialHair.yPosition;
		for (const side of [-1, 1])
			quads.push({ part: 'mustache', texture: mustache, centre: [MASK_CENTRE + (side * width) / 2, y], across: [-side * width, 0], down: [0, MUSTACHE.height * size] });
	}
	return quads;
}

export interface MaskImage {
	width: number;
	height: number;
	/** RGBA8, alpha not premultiplied. */
	rgba: Uint8Array;
}

const rgb = (hex: string): Rgb => {
	const n = parseInt(hex.slice(1), 16);
	return [n >> 16, (n >> 8) & 255, n & 255];
};
const WHITE: Rgb = [255, 255, 255];
/** Only eye style 20 has any. */
const EYESHADOW: Rgb = [0, 255, 255];

/** Turns a texel into its finished colour, in place, and returns its opacity. */
type Tint = (texel: number[]) => number;

/** Each channel lights its own colour and the results add up; alpha is the texture's own. */
const addLayers =
	(...layers: [Rgb, Rgb, Rgb]): Tint =>
	(texel) => {
		const [r, g, b] = texel;
		for (let c = 0; c < 3; c++) texel[c] = Math.min(1, (r * layers[0][c] + g * layers[1][c] + b * layers[2][c]) / 255);
		return texel[3];
	};

/** One colour throughout; the texture says only how solid it is. */
const flat =
	(colour: Rgb): Tint =>
	(texel) => {
		const [alpha] = texel;
		for (let c = 0; c < 3; c++) texel[c] = colour[c] / 255;
		return alpha;
	};

const pick = (palette: readonly string[], index: number): Rgb => rgb(palette[index] ?? palette[0]);

function tintFor(part: MaskPart, mii: Mii): Tint {
	switch (part) {
		case 'eyes':
			return addLayers(EYESHADOW, WHITE, pick(EYE_COLOURS, mii.eyes.colour));
		case 'mouth':
			return addLayers(pick(MOUTH_COLOURS, mii.mouth.colour), pick(UPPER_LIP_COLOURS, mii.mouth.colour), WHITE);
		case 'eyebrows':
			return flat(pick(HAIR_COLOURS, mii.eyebrows.colour));
		case 'mustache':
			return flat(pick(HAIR_COLOURS, mii.facialHair.colour));
		case 'mole':
			return flat(rgb(MOLE_COLOUR));
	}
}

/**
 * Draws a Mii's face mask from the caller's own face library.
 *
 * Colour and opacity are worked out separately, as the console does. Colour goes from the
 * top feature down, each one filling in only where those above are not opaque. Opacity is
 * the sum of the squares of every feature's own, so soft edges come out thinner.
 */
/** `expression` indexes `EXPRESSIONS`. */
export async function composeMask(archive: Archive, mii: Mii, size = 512, expression = 0): Promise<MaskImage> {
	return composeQuads(archive, mii, maskQuads(mii, expression), size);
}

/** Draws the given features, bottom first, tinted with the Mii's colours. */
export async function composeQuads(archive: Archive, mii: Mii, quads: readonly MaskQuad[], size = 512): Promise<MaskImage> {
	const canvas: Canvas = { size, colour: new Float32Array(size * size * 3), cover: new Float32Array(size * size), alpha: new Float32Array(size * size) };
	const images = new Map<number, Image[] | undefined>();
	for (const quad of [...quads].reverse()) {
		if (!images.has(quad.texture)) {
			const record = archive.textures[quad.texture];
			const bytes = record && record.compressedSize > 0 ? await inflateRecord(archive, record) : undefined;
			const texture = bytes && decodeTexture(bytes);
			images.set(quad.texture, texture && !texture.placeholder ? halvings({ ...texture, channels: texture.bytesPerElement }, texture.levels) : undefined);
		}
		const image = images.get(quad.texture);
		if (image) drawQuad(canvas, quad, image, tintFor(quad.part, mii));
	}
	const rgba = new Uint8Array(size * size * 4);
	for (let i = 0; i < size * size; i++) {
		for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round(canvas.colour[i * 3 + c] * 255);
		rgba[i * 4 + 3] = Math.round(Math.min(1, canvas.alpha[i]) * 255);
	}
	return { width: size, height: size, rgba };
}

interface Canvas {
	size: number;
	/** 0-1, three per pixel. */
	colour: Float32Array;
	/** The highest opacity drawn so far, which is how much of what lies beneath is hidden. */
	cover: Float32Array;
	alpha: Float32Array;
}

/** Draws one textured parallelogram beneath what is there. A pixel is covered when its centre is. */
function drawQuad({ size, colour, cover, alpha: total }: Canvas, quad: MaskQuad, levels: readonly Image[], tint: Tint): void {
	const unit = size / MASK_UNITS;
	const [cx, cy] = [quad.centre[0] * unit, quad.centre[1] * unit];
	const [ax, ay] = [quad.across[0] * unit, quad.across[1] * unit];
	const [dx, dy] = [quad.down[0] * unit, quad.down[1] * unit];
	const det = ax * dy - ay * dx;
	if (Math.abs(det) < 1e-9) return;
	const reachX = (Math.abs(ax) + Math.abs(dx)) / 2 + 1;
	const reachY = (Math.abs(ay) + Math.abs(dy)) / 2 + 1;
	const { width, height } = levels[0];
	const shrink = Math.max(Math.hypot((dy / det) * width, (ay / det) * height), Math.hypot((dx / det) * width, (ax / det) * height));

	const texel = [0, 0, 0, 0];
	for (let py = Math.max(0, Math.floor(cy - reachY)); py < Math.min(size, cy + reachY); py++) {
		for (let px = Math.max(0, Math.floor(cx - reachX)); px < Math.min(size, cx + reachX); px++) {
			const [x, y] = [px + 0.5 - cx, py + 0.5 - cy];
			const u = (x * dy - y * dx) / det;
			const v = (y * ax - x * ay) / det;
			if (Math.abs(u) > 0.5 || Math.abs(v) > 0.5) continue;
			sample(levels, u + 0.5, v + 0.5, shrink, texel);
			const alpha = tint(texel);
			if (alpha === 0) continue;
			const o = py * size + px;
			const hidden = cover[o];
			for (let c = 0; c < 3; c++) colour[o * 3 + c] = texel[c] * (1 - hidden) + colour[o * 3 + c] * hidden;
			cover[o] = Math.max(hidden, alpha);
			total[o] += alpha * alpha;
		}
	}
}
