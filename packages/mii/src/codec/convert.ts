import { RANGES } from '../data/ranges.js';
import type { Generation, Mii } from '../model/types.js';
import { getValue, setValue } from './shared/access.js';
import type { BuildOptions } from './shared/spec.js';
import { buildWith, validateMii } from './shared/engine.js';
import { FFSD_SPEC } from './ffsd/spec.js';
import { RCD_SPEC } from './rcd/spec.js';

export interface LossyField {
	path: string;
	/** Value in the source Mii, when it has one. */
	from?: number;
	/** What the target stores instead; absent when the field is dropped. */
	to?: number;
	reason: string;
}

export interface ConversionResult {
	bytes: Uint8Array;
	mii: Mii;
	/** Information that does not survive in the target format. */
	lossy: LossyField[];
	/**
	 * Mappings applied without a documented source (numeric IDs are assumed to
	 * be shared between the formats; see docs/formats.md section 7).
	 */
	assumptions: string[];
}

/** Value assumed for a Wii U y-scale when the Wii Mii has none (the editor's centre; seen in the maintainer's own Mii). */
const WIIU_Y_SCALE_DEFAULT = 3;
const WIIU_ONLY_NEUTRAL: Record<string, number> = {
	'face.wrinkles': 0,
	'face.makeup': 0,
	'eyes.yScale': WIIU_Y_SCALE_DEFAULT,
	'eyebrows.yScale': WIIU_Y_SCALE_DEFAULT,
	'mouth.yScale': WIIU_Y_SCALE_DEFAULT
};

function clone(mii: Mii): Mii {
	return structuredClone(mii);
}

/** Convert at the model level. Throws only if the source Mii is itself invalid. */
export function convertModel(mii: Mii, to: Generation): Omit<ConversionResult, 'bytes'> {
	const lossy: LossyField[] = [];
	const assumptions: string[] = [];
	if (mii.generation === to) return { mii: clone(mii), lossy, assumptions };
	const out = clone(mii);
	out.generation = to;
	out.unknown = undefined;
	// Identity fields differ in size between the formats and are identifying: never carried over.
	if (mii.identity) {
		delete out.identity;
		lossy.push({ path: 'identity', reason: 'Mii ID, system ID and creator MAC are not carried across formats' });
	}
	const target = RANGES[to];
	const source = RANGES[mii.generation];

	if (to === 'wiiu') {
		const feature = mii.face.feature ?? 0;
		delete out.face.feature;
		if (feature !== 0) {
			lossy.push({ path: 'face.feature', from: feature, reason: 'no verified mapping from the Wii facial feature to Wii U wrinkles/makeup' });
		}
		for (const [path, v] of Object.entries(WIIU_ONLY_NEUTRAL)) setValue(out as unknown as Record<string, unknown>, path, v);
		assumptions.push('Wii style IDs are assumed to equal Wii U style IDs for the same part (checked on one Mii only).');
		assumptions.push(`Wii U y-scales are set to ${WIIU_Y_SCALE_DEFAULT}, wrinkles and makeup to 0, since the Wii has no such fields.`);
	} else {
		for (const path of Object.keys(WIIU_ONLY_NEUTRAL)) {
			const v = getValue(mii, path);
			if (v !== undefined && v !== WIIU_ONLY_NEUTRAL[path]) lossy.push({ path, from: v, reason: 'the Wii format has no such field' });
			const parts = path.split('.');
			delete (out as unknown as Record<string, Record<string, unknown>>)[parts[0]][parts[1]];
		}
		out.face.feature = 0;
		assumptions.push('Wii style IDs are assumed to equal Wii U style IDs for the same part (checked on one Mii only).');
		for (const [path, r] of Object.entries(target)) {
			const v = getValue(mii, path);
			if (v !== undefined && v > r.max) {
				lossy.push({ path, from: v, to: r.min, reason: `${v} is above the Wii maximum ${r.max}` });
				setValue(out as unknown as Record<string, unknown>, path, r.min);
			}
		}
	}
	// Keep only values the target range table knows about; anything else is a model bug.
	for (const path of Object.keys(source)) {
		if (!(path in target) && getValue(out, path) !== undefined && !(path in WIIU_ONLY_NEUTRAL)) {
			throw new Error(`conversion left ${path} behind`);
		}
	}
	return { mii: out, lossy, assumptions };
}

/** Wii <-> Wii U conversion straight to bytes: `from` is the source Mii's own generation. */
export function convert(mii: Mii, to: Generation, options: BuildOptions = {}): ConversionResult {
	const issues = validateMii(mii);
	if (issues.length > 0) throw new RangeError(`source Mii is invalid: ${issues[0].message}`);
	const { mii: out, lossy, assumptions } = convertModel(mii, to);
	const spec = to === 'wii' ? RCD_SPEC : FFSD_SPEC;
	return { bytes: buildWith(spec, out, options), mii: out, lossy, assumptions };
}
