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

/** Wii U y-scale starting value (no source documents a default; this is the editor centre in the maintainer's Mii). */
const Y_SCALE_START = 3;

/** A new Mii at each field's documented default, or its minimum where none is documented. */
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
		setPath(mii, path, path.endsWith('yScale') ? Y_SCALE_START : (r.default ?? r.min));
	}
	// Eyebrow rotation and eye rotation defaults vary by style on real hardware; 0 is always valid.
	return mii;
}

/** True when the format has this field at all (greys out controls the Wii lacks). */
export function hasField(generation: Generation, path: string): boolean {
	return path in RANGES[generation];
}
