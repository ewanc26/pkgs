import { validateMii } from '../codec/shared/engine.js';
import type { Issue, Result } from '../model/result.js';
import type { Generation, Identity, Mii } from '../model/types.js';
import { isTypedBlobRef, jsonToLex } from '@atproto/lex';
import * as character from '../lexicons/click/croft/mii/character.js';

export const CHARACTER_NSID = 'click.croft.mii.character';
export const CURRENT_NSID = 'click.croft.mii.current';

export type CharacterRecord = character.Main;

export interface ToRecordOptions {
	/**
	 * Include the Mii ID, system ID and creator MAC. Off by default: these
	 * identify the console and the person who made the Mii.
	 */
	includeIdentity?: boolean;
	/** Keep the original console bytes in `source.bytes`. Off by default; the bytes contain the identity fields. */
	includeSourceBytes?: Uint8Array;
	origin?: 'file' | 'pnid' | 'editor';
	/** A blob already uploaded with com.atproto.repo.uploadBlob. */
	render?: unknown;
	createdAt?: string;
}

function compact<T extends object>(o: T): T {
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** Map a Mii to a `click.croft.mii.character` record. Never includes identity unless asked. */
export function toRecord(mii: Mii, options: ToRecordOptions = {}): CharacterRecord {
	const issues = validateMii(mii);
	if (issues.length > 0) throw new RangeError(`cannot publish an invalid Mii: ${issues[0].message}`);
	const record: Record<string, unknown> = {
		$type: CHARACTER_NSID,
		generation: mii.generation,
		name: mii.name,
		creatorName: mii.creatorName,
		sex: mii.sex,
		birthday: { ...mii.birthday },
		favouriteColour: mii.favouriteColour,
		favourite: mii.favourite,
		height: mii.height,
		weight: mii.weight,
		face: compact({ ...mii.face }),
		hair: { ...mii.hair },
		eyebrows: compact({ ...mii.eyebrows }),
		eyes: compact({ ...mii.eyes }),
		nose: { ...mii.nose },
		mouth: compact({ ...mii.mouth }),
		facialHair: { ...mii.facialHair },
		glasses: { ...mii.glasses },
		mole: { ...mii.mole },
		createdAt: options.createdAt ?? new Date().toISOString(),
		source: compact({
			format: mii.generation,
			origin: options.origin ?? 'editor',
			bytes: options.includeSourceBytes
		})
	};
	if (options.includeIdentity && mii.identity) {
		const id: Identity = {};
		for (const k of ['miiId', 'systemId', 'creatorMac'] as const) if (mii.identity[k]) id[k] = mii.identity[k];
		record.identity = id;
	}
	// uploadBlob answers with plain JSON ({ ref: { $link } }); the lexicon wants a decoded BlobRef.
	if (options.render) record.render = isTypedBlobRef(options.render) ? options.render : jsonToLex(options.render as never);
	// Validate what we are about to send against the generated lexicon, not just our own ranges.
	const checked = character.$safeValidate(record as never);
	if (!checked.success) {
		throw new RangeError(`record does not match click.croft.mii.character: ${String(checked.reason?.message ?? checked.reason)}`);
	}
	return record as unknown as CharacterRecord;
}

function missing(path: string): Issue {
	return { code: 'format', path, message: `record has no ${path}` };
}

/**
 * Read a record from a PDS. Validates against the generated lexicon, then
 * against the declared generation's own ranges and style IDs.
 */
export function fromRecord(record: unknown): Result<Mii> {
	const parsed = character.$safeValidate(record as never);
	if (!parsed.success) {
		return { ok: false, errors: [{ code: 'format', message: String(parsed.reason?.message ?? parsed.reason ?? "record does not match the lexicon") }], warnings: [] };
	}
	const r = parsed.value as CharacterRecord;
	const errors: Issue[] = [];
	for (const key of ['creatorName', 'sex', 'birthday', 'favouriteColour', 'favourite', 'height', 'weight', 'face', 'hair', 'eyebrows', 'eyes', 'nose', 'mouth', 'facialHair', 'glasses', 'mole'] as const) {
		if (r[key] === undefined) errors.push(missing(key));
	}
	if (r.generation !== 'wii' && r.generation !== 'wiiu') {
		errors.push({ code: 'format', path: 'generation', message: `unknown generation ${String(r.generation)}` });
	}
	if (errors.length > 0) return { ok: false, errors, warnings: [] };
	const mii = {
		generation: r.generation as Generation,
		name: r.name,
		creatorName: r.creatorName,
		sex: r.sex,
		birthday: r.birthday,
		favouriteColour: r.favouriteColour,
		favourite: r.favourite,
		height: r.height,
		weight: r.weight,
		face: r.face,
		hair: r.hair,
		eyebrows: r.eyebrows,
		eyes: r.eyes,
		nose: r.nose,
		mouth: r.mouth,
		facialHair: r.facialHair,
		glasses: r.glasses,
		mole: r.mole
	} as unknown as Mii;
	if (r.identity) {
		mii.identity = { miiId: r.identity.miiId, systemId: r.identity.systemId, creatorMac: r.identity.creatorMac };
	}
	const issues = validateMii(mii);
	if (issues.length > 0) return { ok: false, errors: issues, warnings: [] };
	return { ok: true, value: mii, warnings: [] };
}
