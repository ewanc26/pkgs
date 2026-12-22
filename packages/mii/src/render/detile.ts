/**
 * De-tiling for Wii U (GX2) "2D thin1" surfaces, implemented from the public
 * description of the layout (Kinnay's Nintendo File Formats, "GX2 > Tiling"),
 * not from addrlib or FFL code. Verified on one 8-bit texture of
 * FFLResHigh.dat; other element sizes follow the same documented formulas but
 * are unverified, and the pitch/padding rules of a surface are the caller's.
 *
 * Only the first mip level of a surface is handled.
 */

/** Which stream (0-7) a micro tile at (x, y) belongs to before the swizzle XOR. */
const STREAMS = [
	[0, 3, 4, 7],
	[1, 2, 5, 6],
	[4, 7, 0, 3],
	[5, 6, 1, 2],
	[2, 1, 6, 5],
	[3, 0, 7, 4],
	[6, 5, 2, 1],
	[7, 4, 3, 0]
] as const;

const bit = (v: number, i: number): number => (v >> i) & 1;

/** Storage index of element (x, y) inside an 8x8 micro tile for a given element size. */
export function microTileIndex(x: number, y: number, bytesPerElement: number): number {
	const bits =
		bytesPerElement === 1
			? [bit(y, 2), bit(y, 0), bit(y, 1), bit(x, 2), bit(x, 1), bit(x, 0)]
			: bytesPerElement === 2
				? [bit(y, 2), bit(y, 1), bit(y, 0), bit(x, 2), bit(x, 1), bit(x, 0)]
				: bytesPerElement === 4
					? [bit(y, 2), bit(y, 1), bit(x, 2), bit(y, 0), bit(x, 1), bit(x, 0)]
					: bytesPerElement === 8
						? [bit(y, 2), bit(y, 1), bit(x, 2), bit(x, 1), bit(y, 0), bit(x, 0)]
						: [bit(y, 2), bit(y, 1), bit(x, 2), bit(x, 1), bit(x, 0), bit(y, 0)];
	return bits.reduce((v, b) => v * 2 + b, 0);
}

export interface DetileOptions {
	width: number;
	height: number;
	/** 1, 2, 4, 8 or 16. */
	bytesPerElement: 1 | 2 | 4 | 8 | 16;
	/** The surface's swizzle value (0 in the one verified case). */
	swizzle?: number;
	/** Stored row length in elements, when the surface is padded wider than `width`. */
	pitch?: number;
	/** Stored row count, when the surface is padded taller than `height`. */
	paddedHeight?: number;
}

/**
 * Returns the linear image (rows of `pitch` elements, `pitch` rounded up to a whole
 * macro tile, 32 elements) and that pitch. Missing input data leaves zeros.
 */
export function detile2dThin1(data: Uint8Array, o: DetileOptions): { pixels: Uint8Array; pitch: number } {
	const bpe = o.bytesPerElement;
	const swz = (o.swizzle ?? 0) & 7;
	const macroW = 4;
	const macroH = 2;
	const microW = Math.ceil(Math.max(o.width, o.pitch ?? 0) / 8);
	const microH = Math.ceil(Math.max(o.height, o.paddedHeight ?? 0) / 8);
	const gridW = Math.ceil(microW / macroW) * macroW;
	const gridH = Math.ceil(microH / macroH) * macroH;

	const streams: Array<Array<[number, number]>> = Array.from({ length: 8 }, () => []);
	for (let my = 0; my < gridH / macroH; my++) {
		for (let mx = 0; mx < gridW / macroW; mx++) {
			for (let j = 0; j < macroH; j++) {
				for (let i = 0; i < macroW; i++) {
					const x = mx * macroW + i;
					const y = my * macroH + j;
					streams[STREAMS[y % 8][x % 4] ^ swz].push([x, y]);
				}
			}
		}
	}

	const microBytes = 64 * bpe;
	const perChunk = Math.max(1, Math.floor(256 / microBytes));
	const pitch = gridW * 8;
	const pixels = new Uint8Array(pitch * gridH * 8 * bpe);
	let k = 0;
	for (let c = 0; c < streams[0].length; c += perChunk) {
		for (let s = 0; s < 8; s++) {
			for (const [mx, my] of streams[s].slice(c, c + perChunk)) {
				const base = k++ * microBytes;
				if (base + microBytes > data.length) continue;
				for (let yy = 0; yy < 8; yy++) {
					for (let xx = 0; xx < 8; xx++) {
						const src = base + microTileIndex(xx, yy, bpe) * bpe;
						const dst = ((my * 8 + yy) * pitch + mx * 8 + xx) * bpe;
						pixels.set(data.subarray(src, src + bpe), dst);
					}
				}
			}
		}
	}
	return { pixels, pitch };
}
