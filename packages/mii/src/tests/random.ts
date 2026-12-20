import { EDITOR_ORDER_WIIU } from '../data/editor-order.js';
import { RANGES } from '../data/ranges.js';
import type { Generation, Mii } from '../model/types.js';
import { setValue } from '../codec/shared/access.js';

/** Small seeded PRNG so failures reproduce. */
export function rng(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
		return s / 2 ** 32;
	};
}

const STYLE_SETS: Record<string, readonly number[]> = {
	'face.shape': EDITOR_ORDER_WIIU.face.flat(),
	'hair.style': EDITOR_ORDER_WIIU.hair.flat(),
	'eyebrows.style': EDITOR_ORDER_WIIU.eyebrows.flat(),
	'eyes.style': EDITOR_ORDER_WIIU.eyes.flat(),
	'nose.style': EDITOR_ORDER_WIIU.nose.flat(),
	'mouth.style': EDITOR_ORDER_WIIU.mouth.flat()
};

/** A random valid Mii; `pick` chooses min, max or random for every ranged field. */
export function randomMii(generation: Generation, next: () => number, mode: 'random' | 'min' | 'max' = 'random'): Mii {
	const target: Record<string, unknown> = { generation, name: 'Test', creatorName: 'Maker' };
	for (const [path, r] of Object.entries(RANGES[generation])) {
		let v = mode === 'min' ? r.min : mode === 'max' ? r.max : r.min + Math.floor(next() * (r.max - r.min + 1));
		const set = generation === 'wiiu' ? STYLE_SETS[path] : undefined;
		if (set) v = mode === 'min' ? Math.min(...set) : mode === 'max' ? Math.max(...set) : set[Math.floor(next() * set.length)];
		setValue(target, path, v);
	}
	target.sex = next() < 0.5 ? 'male' : 'female';
	setValue(target, 'favourite', next() < 0.5 ? 1 : 0);
	setValue(target, 'hair.flip', next() < 0.5 ? 1 : 0);
	setValue(target, 'mole.enabled', next() < 0.5 ? 1 : 0);
	return target as unknown as Mii;
}
