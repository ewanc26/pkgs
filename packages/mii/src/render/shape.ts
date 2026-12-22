/**
 * Parsing of one face-library shape (mesh) record.
 *
 * The layout was worked out from the maintainer's own FFLResHigh.dat and checked
 * against its 583 readable shapes (see docs/ffra.md); no FFL code was consulted.
 * Integers and floats are big-endian.
 *
 *   0x00  six u32 buffer offsets: position, normal, uv, attribute 3, colour, index
 *   0x18  six u32 sizes: bytes of position, normal, uv, attribute 3 and colour,
 *         then the number of u16 indices
 *   0x30  six f32: bounding box (min x, y, z, then max x, y, z)
 *   0x48  the buffers
 */

export interface Shape {
	vertexCount: number;
	/** xyz per vertex. */
	positions: Float32Array;
	/** xyz per vertex, unpacked from 10-10-10-2 signed-normalised words (about unit length). */
	normals: Float32Array;
	/** uv per vertex, when the shape has texture coordinates. */
	uvs?: Float32Array;
	/**
	 * Four bytes per vertex of an attribute that is present in some shapes. It is not
	 * a packed unit vector, and its meaning is not known, so it is kept raw.
	 */
	attribute3?: Uint8Array;
	/**
	 * Four bytes per vertex (read as RGBA; that is an inference). Shapes store either
	 * one value shared by every vertex or one per vertex; both are returned per vertex.
	 */
	colours: Uint8Array;
	/** Triangle list. */
	indices: Uint16Array;
	/** The bounding box stored in the header: [minX, minY, minZ, maxX, maxY, maxZ]. */
	bounds: [number, number, number, number, number, number];
}

export type ShapeResult = { ok: true; shape: Shape } | { ok: false; error: string };

const HEADER_BYTES = 0x48;
const fail = (error: string): ShapeResult => ({ ok: false, error });

/** Signed-normalised 10-bit component. */
const snorm10 = (bits: number): number => ((bits << 22) >> 22) / 511;

/** Never throws: malformed records come back as `{ ok: false }`. */
export function parseShape(bytes: Uint8Array): ShapeResult {
	if (bytes.length < HEADER_BYTES) return fail('shape record is shorter than its header');
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const word = (i: number): number => view.getUint32(i * 4);
	const offsets = [0, 1, 2, 3, 4, 5].map(word);
	const sizes = [6, 7, 8, 9, 10, 11].map(word);

	if (sizes[0] === 0) {
		// An empty mesh keeps only its header.
		return fail('shape has no vertices');
	}
	if (sizes[0] % 16 !== 0) return fail('position buffer is not a whole number of 16-byte vertices');
	const count = sizes[0] / 16;
	const indexCount = sizes[5];
	if (indexCount % 3 !== 0) return fail('index count is not a multiple of 3');

	const within = (offset: number, size: number): boolean => offset >= HEADER_BYTES && offset + size <= bytes.length;
	const spans: Array<[number, number]> = [
		[offsets[0], sizes[0]],
		[offsets[1], sizes[1]],
		[offsets[2], sizes[2]],
		[offsets[3], sizes[3]],
		[offsets[4], sizes[4]],
		[offsets[5], indexCount * 2]
	];
	for (const [offset, size] of spans) if (!within(offset, size)) return fail('a buffer lies outside the record');

	if (sizes[1] !== count * 4) return fail('normal buffer is not 4 bytes per vertex');
	if (sizes[2] !== 0 && sizes[2] !== count * 8) return fail('uv buffer is not 8 bytes per vertex');
	if (sizes[3] !== 0 && sizes[3] !== count * 4) return fail('attribute 3 is not 4 bytes per vertex');
	if (sizes[4] !== 4 && sizes[4] !== count * 4) return fail('colour is neither one 4-byte value nor 4 bytes per vertex');

	const positions = new Float32Array(count * 3);
	const normals = new Float32Array(count * 3);
	for (let v = 0; v < count; v++) {
		for (let c = 0; c < 3; c++) positions[v * 3 + c] = view.getFloat32(offsets[0] + v * 16 + c * 4);
		const packed = view.getUint32(offsets[1] + v * 4);
		normals[v * 3] = snorm10(packed & 1023);
		normals[v * 3 + 1] = snorm10((packed >>> 10) & 1023);
		normals[v * 3 + 2] = snorm10((packed >>> 20) & 1023);
	}
	let uvs: Float32Array | undefined;
	if (sizes[2] !== 0) {
		uvs = new Float32Array(count * 2);
		for (let i = 0; i < count * 2; i++) uvs[i] = view.getFloat32(offsets[2] + i * 4);
	}
	const indices = new Uint16Array(indexCount);
	for (let i = 0; i < indexCount; i++) {
		const index = view.getUint16(offsets[5] + i * 2);
		if (index >= count) return fail('an index points past the last vertex');
		indices[i] = index;
	}
	const colours = new Uint8Array(count * 4);
	if (sizes[4] === count * 4) colours.set(bytes.subarray(offsets[4], offsets[4] + count * 4));
	else for (let v = 0; v < count; v++) colours.set(bytes.subarray(offsets[4], offsets[4] + 4), v * 4);
	const bounds = [0, 1, 2, 3, 4, 5].map((i) => view.getFloat32(0x30 + i * 4)) as Shape['bounds'];

	return {
		ok: true,
		shape: {
			vertexCount: count,
			positions,
			normals,
			uvs,
			attribute3: sizes[3] !== 0 ? bytes.slice(offsets[3], offsets[3] + sizes[3]) : undefined,
			colours,
			indices,
			bounds
		}
	};
}
