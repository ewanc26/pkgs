import {
	RCD_SIZE,
	FFSD_SIZE,
	buildFfsd,
	buildRcd,
	convertModel,
	parseFfsd,
	parseRcd,
	stripIdentity,
	validateRcd,
	type Issue,
	type LossyField,
	type Mii
} from '@ewanc26/mii';

export interface Imported {
	mii: Mii;
	/** CRC and range problems found while reading leniently; shown, never hidden. */
	warnings: Issue[];
	format: 'rcd' | 'ffsd';
}

export type ImportOutcome = { ok: true; value: Imported } | { ok: false; errors: Issue[] };

/** Read a file's bytes as a Mii: by size, strict first and lenient as a fallback. Identity is stripped. */
export function importBytes(bytes: Uint8Array): ImportOutcome {
	const format = bytes.length === RCD_SIZE ? 'rcd' : bytes.length === FFSD_SIZE ? 'ffsd' : undefined;
	if (!format) {
		return {
			ok: false,
			errors: [{ code: 'length', message: `A Mii file is ${RCD_SIZE} bytes (Wii .rcd) or ${FFSD_SIZE} bytes (Wii U .ffsd); this one is ${bytes.length}.` }]
		};
	}
	const parse = format === 'rcd' ? parseRcd : parseFfsd;
	const strict = parse(bytes);
	if (strict.ok) return { ok: true, value: { mii: stripIdentity(strict.value), warnings: [], format } };
	const lenient = parse(bytes, { strict: false });
	if (lenient.ok) return { ok: true, value: { mii: stripIdentity(lenient.value), warnings: strict.errors, format } };
	return { ok: false, errors: lenient.errors };
}

export interface Exported {
	bytes: Uint8Array;
	filename: string;
	/** What the target format cannot keep; empty when nothing is lost. */
	lossy: LossyField[];
	assumptions: string[];
}

function safeName(name: string): string {
	const cleaned = name.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '');
	return cleaned || 'mii';
}

/** Build a `.rcd` or `.ffsd` file, converting first when the Mii is of the other generation. */
export function exportAs(mii: Mii, format: 'rcd' | 'ffsd'): Exported {
	const target = format === 'rcd' ? 'wii' : 'wiiu';
	const { mii: converted, lossy, assumptions } = convertModel(mii, target);
	const bytes = format === 'rcd' ? buildRcd(converted) : buildFfsd(converted);
	return { bytes, filename: `${safeName(mii.name)}.${format}`, lossy, assumptions };
}

/** Problems that would stop the Mii being saved or exported; empty when it is valid. */
export const problems = validateRcd;
