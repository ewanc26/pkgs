/** The meshes that make up a Mii's head, placed and coloured. See docs/mask.md. */
import { CAP_TEXTURES, FACES, GLASSES, HEIGHT_STEP, NOSE, SHAPES } from '../data/head-layout.js';
import { FAVOURITE_COLOURS, GLASSES_COLOURS, HAIR_COLOURS, SKIN_COLOURS } from '../data/palette.js';
import type { Mii } from '../model/types.js';
import { inflateRecord, type Archive } from './archive.js';
import { textureIndex } from './parts.js';
import { parseShape } from './shape.js';

export type HeadPartName = 'face' | 'beard' | 'nose' | 'forehead' | 'hair' | 'cap' | 'mask' | 'noseLine' | 'glasses';

export interface HeadPart {
	name: HeadPartName;
	/** Slot in the face library's shape table. */
	shape: number;
	/** Applied to each axis before `translate`. A negative x is a mirror image. */
	scale: readonly [number, number, number];
	translate: readonly [number, number, number];
	/** #rrggbb; white for the mask, which carries its own colours. */
	colour: string;
	/** Texture slot, for the hat, nose line and glasses. The mask's texture comes from `composeMask`. */
	texture?: number;
}

const NONE = [1, 1, 1] as const;
const pick = (palette: readonly string[], index: number): string => palette[index] ?? palette[0];

/**
 * The parts a Mii's head is made of, solid ones first. Some hairstyles have no forehead or
 * cap: their slots in the face library are empty and {@link buildHead} leaves them out.
 */
export function headParts(mii: Mii): HeadPart[] {
	const face = FACES[mii.face.shape] ?? FACES[0];
	const skin = pick(SKIN_COLOURS, mii.face.skin);
	const raised = [0, face.up, 0] as const;
	const parts: HeadPart[] = [{ name: 'face', shape: SHAPES.face + mii.face.shape, scale: NONE, translate: [0, 0, 0], colour: skin }];

	// Beards 4 and 5 are painted on the face rather than modelled.
	if (mii.facialHair.beard >= 1 && mii.facialHair.beard <= 3) {
		parts.push({
			name: 'beard',
			shape: SHAPES.beard + mii.facialHair.beard - 1,
			scale: NONE,
			translate: [0, ...face.beard],
			colour: pick(HAIR_COLOURS, mii.facialHair.colour)
		});
	}

	const noseSize = NOSE.base + NOSE.step * mii.nose.scale;
	const nose = {
		scale: [noseSize, noseSize, noseSize] as const,
		translate: [0, NOSE.y - HEIGHT_STEP * mii.nose.yPosition + face.up, NOSE.z + face.forward] as const
	};
	parts.push({ name: 'nose', shape: SHAPES.nose + mii.nose.style, ...nose, colour: skin });

	const flip = [mii.hair.flip ? -1 : 1, 1, 1] as const;
	const { style } = mii.hair;
	parts.push(
		{ name: 'forehead', shape: SHAPES.forehead + style, scale: flip, translate: raised, colour: skin },
		{ name: 'hair', shape: SHAPES.hair + style, scale: flip, translate: raised, colour: pick(HAIR_COLOURS, mii.hair.colour) },
		{ name: 'cap', shape: SHAPES.cap + style, scale: flip, translate: raised, colour: pick(FAVOURITE_COLOURS, mii.favouriteColour), texture: CAP_TEXTURES + style },
		{ name: 'mask', shape: SHAPES.mask + mii.face.shape, scale: NONE, translate: [0, 0, 0], colour: '#ffffff' },
		{ name: 'noseLine', shape: SHAPES.noseLine + mii.nose.style, ...nose, colour: '#000000', texture: textureIndex('nose', mii.nose.style) }
	);

	if (mii.glasses.style > 0) {
		const size = GLASSES.base + GLASSES.step * mii.glasses.scale;
		parts.push({
			name: 'glasses',
			shape: SHAPES.glasses,
			scale: [size, size, 1],
			translate: [0, GLASSES.y - HEIGHT_STEP * mii.glasses.yPosition + face.up, GLASSES.z + face.forward],
			colour: pick(GLASSES_COLOURS, mii.glasses.colour),
			texture: textureIndex('glasses', mii.glasses.style)
		});
	}
	return parts;
}

export interface HeadMesh extends HeadPart {
	/** xyz per vertex, already placed. */
	positions: Float32Array;
	normals: Float32Array;
	uvs?: Float32Array;
	/** Four bytes per vertex: how the surface takes highlights. See docs/picture.md. */
	surface: Uint8Array;
	/** Which way the strands run: signed bytes, four per vertex with the last unused. Hair only. */
	strands?: Uint8Array;
	/** Triangle list, wound the same way whether or not the part is mirrored. */
	indices: Uint16Array;
}

/** Reads the head's meshes from the caller's own face library and puts them in place. */
export async function buildHead(archive: Archive, mii: Mii): Promise<HeadMesh[]> {
	const meshes: HeadMesh[] = [];
	for (const part of headParts(mii)) {
		const record = archive.shapes[part.shape];
		if (!record || record.compressedSize === 0) continue;
		const bytes = await inflateRecord(archive, record);
		const parsed = bytes && parseShape(bytes);
		if (!parsed || !parsed.ok) continue;
		const { shape } = parsed;
		const positions = shape.positions.map((v, i) => v * part.scale[i % 3] + part.translate[i % 3]);
		const strands = shape.attribute3?.slice();
		const mirrored = part.scale[0] < 0;
		const normals = mirrored ? shape.normals.map((v, i) => (i % 3 === 0 ? -v : v)) : shape.normals;
		const indices = shape.indices.slice();
		if (mirrored) for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
		if (mirrored && strands) for (let i = 0; i < strands.length; i += 4) strands[i] = -strands[i];
		meshes.push({ ...part, positions, normals, uvs: shape.uvs, surface: shape.colours, strands, indices });
	}
	return meshes;
}
