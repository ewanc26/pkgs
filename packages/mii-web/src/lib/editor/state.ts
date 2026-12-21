import { RANGES, type Generation, type Mii } from '@ewanc26/mii';

/** Dotted-path read of a numeric/boolean/string model value. */
export function getPath(mii: Mii, path: string): unknown {
	return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], mii);
}

/** Dotted-path write, creating missing intermediate objects. */
export function setPath(mii: Mii, path: string, value: unknown): void {
	const parts = path.split('.');
	let cur = mii as unknown as Record<string, unknown>;
	for (const part of parts.slice(0, -1)) {
		if (typeof cur[part] !== 'object' || cur[part] === null) cur[part] = {};
		cur = cur[part] as Record<string, unknown>;
	}
	cur[parts[parts.length - 1]] = value;
}

/**
 * Where a new Mii starts when the format documents no default. These are this editor's
 * choices, picked so a new Mii looks like a person: middle height and weight, level eyes and
 * brows (rotation 0 is a steep tilt), and plain parts. All are valid in both formats.
 */
const START: Record<string, number> = {
	height: 64,
	weight: 64,
	'hair.style': 33,
	'hair.colour': 1,
	'eyebrows.style': 8,
	'eyebrows.colour': 1,
	'eyebrows.rotation': 5,
	'eyebrows.yScale': 3,
	'eyes.style': 2,
	'eyes.rotation': 4,
	'eyes.yScale': 3,
	'nose.style': 1,
	'mouth.style': 19,
	'mouth.yScale': 3,
	favouriteColour: 5
};

/** A new Mii at each field's documented default, or this editor's starting value where none is documented. */
export function defaultMii(generation: Generation): Mii {
	const mii = {
		generation,
		name: 'Mii',
		creatorName: '',
		sex: 'male',
		favourite: false,
		hair: { flip: false },
		mole: { enabled: false }
	} as unknown as Mii;
	for (const [path, r] of Object.entries(RANGES[generation])) {
		setPath(mii, path, r.default ?? START[path] ?? r.min);
	}
	return mii;
}

/** Parts a random Mii varies freely; sizes and positions only drift a step from their start. */
const RANDOM_FREE = /\.(style|shape|skin)$|^favouriteColour$|^(height|weight)$|^(eyes|mouth|hair|glasses)\.colour$/;
const RANDOM_NUDGED = /^(eyes|eyebrows|nose|mouth)\.(scale|yPosition|xSpacing|rotation)$/;

/** A random but plausible Mii, keeping the name, creator, sex and birthday of `from`. */
export function randomMii(from: Mii, random: () => number = Math.random): Mii {
	const mii = defaultMii(from.generation);
	const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
	for (const key of ['name', 'creatorName', 'sex', 'birthday', 'favourite'] as const) setPath(mii, key, from[key]);
	for (const [path, r] of Object.entries(RANGES[from.generation])) {
		if (RANDOM_FREE.test(path)) setPath(mii, path, between(r.min, r.max));
		else if (RANDOM_NUDGED.test(path)) {
			const start = getPath(mii, path) as number;
			setPath(mii, path, between(Math.max(r.min, start - 1), Math.min(r.max, start + 1)));
		}
	}
	mii.eyebrows.colour = mii.hair.colour;
	mii.facialHair.colour = mii.hair.colour;
	mii.hair.flip = random() < 0.5;
	// Most people have neither glasses nor a beard.
	if (random() > 0.25) mii.glasses.style = 0;
	if (from.sex === 'male' && random() < 0.2) mii.facialHair.beard = between(1, 3);
	return mii;
}

/** True when the format has this field at all (greys out controls the Wii lacks). */
export function hasField(generation: Generation, path: string): boolean {
	return path in RANGES[generation];
}
