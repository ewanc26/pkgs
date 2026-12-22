/**
 * Reader for the "FFRA" face-library archive (FFLResHigh.dat and friends),
 * written from examining the maintainer's own archive; see docs/ffra.md for
 * what was observed and what is still unknown. Browser-safe: it uses only
 * typed arrays and the standard DecompressionStream.
 *
 * Nothing from the archive is ever stored by this package. Callers hold the
 * bytes in memory (or local storage) on the user's machine.
 */

export const FFRA_MAGIC = 'FFRA';
const HEADER_SIZE = 0x40;
const RECORD_SIZE = 16;
export const TEXTURE_COUNT = 317;
export const SHAPE_COUNT = 857;

/** One table record. A record with `compressedSize === 0` is an empty slot. */
export interface ArchiveRecord {
	index: number;
	/** Byte offset of the zlib stream in the archive. */
	offset: number;
	uncompressedSize: number;
	compressedSize: number;
	/** Four tag bytes of the record, kept raw (meaning not established). */
	tag: number;
}

export interface ArchiveHeader {
	/** The u32 at 4: 0x00070000 in every archive examined ("version 7"). */
	version: number;
	/** The u32 at 8: differs between archives; meaning unknown. */
	id: number;
	/** The u32 at 0xC: larger than the file, so presumably a total uncompressed size. */
	totalUncompressed: number;
}

export interface Archive {
	header: ArchiveHeader;
	textures: ArchiveRecord[];
	shapes: ArchiveRecord[];
	bytes: Uint8Array;
}

export type ArchiveResult = { ok: true; archive: Archive } | { ok: false; error: string };

const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

function table(bytes: Uint8Array, start: number, count: number): ArchiveRecord[] {
	const out: ArchiveRecord[] = [];
	for (let i = 0; i < count; i++) {
		const o = start + i * RECORD_SIZE;
		out.push({
			index: i,
			offset: u32(bytes, o),
			uncompressedSize: u32(bytes, o + 4),
			compressedSize: u32(bytes, o + 8),
			tag: u32(bytes, o + 12)
		});
	}
	return out;
}

/**
 * Parse the archive's header and record tables. Never throws. The two tables
 * are located by the documented counts (317 textures at 0x40, then 857 shapes);
 * archives with other counts (for example Miitomo's) are not supported.
 */
export function readArchive(bytes: Uint8Array): ArchiveResult {
	const shapesAt = HEADER_SIZE + TEXTURE_COUNT * RECORD_SIZE;
	const end = shapesAt + SHAPE_COUNT * RECORD_SIZE;
	if (bytes.length < end) return { ok: false, error: 'file is too small to be a face library' };
	if (String.fromCharCode(...bytes.subarray(0, 4)) !== FFRA_MAGIC) return { ok: false, error: 'not an FFRA face library (bad magic)' };
	const header: ArchiveHeader = { version: u32(bytes, 4), id: u32(bytes, 8), totalUncompressed: u32(bytes, 12) };
	if (header.version !== 0x00070000) return { ok: false, error: `unsupported face library version 0x${header.version.toString(16)}` };
	const textures = table(bytes, HEADER_SIZE, TEXTURE_COUNT);
	const shapes = table(bytes, shapesAt, SHAPE_COUNT);
	for (const r of [...textures, ...shapes]) {
		if (r.compressedSize > 0 && r.offset + r.compressedSize > bytes.length) {
			return { ok: false, error: `record ${r.index} points outside the file` };
		}
	}
	return { ok: true, archive: { header, textures, shapes, bytes } };
}

/** Inflate one record's zlib stream. Resolves undefined for an empty slot, and rejects on corrupt data. */
export async function inflateRecord(archive: Archive, record: ArchiveRecord): Promise<Uint8Array | undefined> {
	if (record.compressedSize === 0) return undefined;
	const src = archive.bytes.subarray(record.offset, record.offset + record.compressedSize);
	const stream = new Blob([src as never]).stream().pipeThrough(new DecompressionStream('deflate'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The 12 trailing bytes of an inflated texture, as observed (see docs/ffra.md). */
export interface TextureTrailer {
	/** Byte size of the first mip level; equals the offset of the second (0 when there is one level). */
	baseLevelSize: number;
	width: number;
	height: number;
	/**
	 * Number of mip levels (inferred: 1 exactly when `baseLevelSize` is 0, for every
	 * texture in FFLResHigh). This byte was first mistaken for a pixel format.
	 */
	mipCount: number;
	/**
	 * The last three bytes, kept raw. The first (0, 1 or 2) selects the element
	 * size, 1, 2 or 4 bytes (see `textureLayout`); the other two are always 0.
	 */
	extra: [number, number, number];
}

export function textureTrailer(inflated: Uint8Array): TextureTrailer | undefined {
	if (inflated.length < 12) return undefined;
	const t = inflated.subarray(inflated.length - 12);
	return {
		baseLevelSize: u32(t, 0),
		width: (t[4] << 8) | t[5],
		height: (t[6] << 8) | t[7],
		mipCount: t[8],
		extra: [t[9], t[10], t[11]]
	};
}
