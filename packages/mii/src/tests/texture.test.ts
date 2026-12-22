import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import { decodeTexture, inflateRecord, readArchive, textureLayout, textureTrailer, toRgba, type TextureTrailer } from '../render/index.js';

const trailer = (o: { base?: number; w: number; h: number; mips?: number; sel: number }) => ({
	baseLevelSize: o.base ?? 0,
	width: o.w,
	height: o.h,
	mipCount: o.mips ?? 1,
	extra: [o.sel, 0, 0] as [number, number, number]
});

function synthetic(o: { w: number; h: number; sel: number; levelBytes: number }): Uint8Array {
	const out = new Uint8Array(o.levelBytes + 12);
	const v = new DataView(out.buffer);
	v.setUint32(o.levelBytes, 0);
	v.setUint16(o.levelBytes + 4, o.w);
	v.setUint16(o.levelBytes + 6, o.h);
	out[o.levelBytes + 8] = 1;
	out[o.levelBytes + 9] = o.sel;
	return out;
}

test('textureLayout: byte 9 selects 1, 2 or 4 bytes per element', () => {
	assert.equal(textureLayout(trailer({ w: 96, h: 96, sel: 0 }), 12 + 12288)?.bytesPerElement, 1);
	assert.equal(textureLayout(trailer({ w: 128, h: 128, sel: 1 }), 12 + 32768)?.bytesPerElement, 2);
	assert.equal(textureLayout(trailer({ base: 73728, w: 96, h: 192, mips: 6, sel: 2 }), 12 + 117504)?.bytesPerElement, 4);
	assert.equal(textureLayout(trailer({ w: 96, h: 96, sel: 3 }), 12 + 12288), undefined);
});

test('textureLayout: pitch pads rows to 128 bytes, height to 16 rows (sizes seen in FFLResHigh)', () => {
	// [width, height, selector, stored level bytes]
	const seen: Array<[number, number, number, number]> = [
		[256, 512, 0, 131072],
		[64, 128, 0, 16384],
		[64, 16, 0, 2048],
		[144, 128, 0, 32768],
		[128, 114, 0, 16384],
		[96, 192, 0, 24576],
		[96, 96, 0, 12288],
		[32, 32, 0, 4096],
		[128, 128, 1, 32768],
		[96, 192, 2, 73728],
		[76, 64, 2, 24576],
		[88, 64, 2, 24576]
	];
	for (const [w, h, sel, bytes] of seen) {
		const l = textureLayout(trailer({ base: bytes, w, h, mips: 2, sel }), 12 + bytes + 1000)!;
		assert.equal(l.pitch * l.paddedHeight * l.bytesPerElement, bytes, `${w}x${h} selector ${sel}`);
	}
});

test('textureLayout: the 8x8 256-byte stand-ins are four bytes per pixel whatever byte 9 says', () => {
	for (const sel of [0, 1, 2]) {
		const l = textureLayout(trailer({ w: 8, h: 8, sel }), 12 + 256)!;
		assert.deepEqual([l.placeholder, l.bytesPerElement, l.pitch, l.paddedHeight], [true, 4, 8, 8]);
	}
});

test('decodeTexture returns tightly packed pixels, and undefined for truncated data', () => {
	const t = decodeTexture(synthetic({ w: 76, h: 64, sel: 2, levelBytes: 0 }));
	assert.equal(t, undefined, 'a level of zero bytes cannot hold the surface');
	const ok = decodeTexture(synthetic({ w: 96, h: 96, sel: 0, levelBytes: 12288 }))!;
	assert.deepEqual([ok.width, ok.height, ok.bytesPerElement, ok.pixels.length], [96, 96, 1, 96 * 96]);
	assert.equal(decodeTexture(new Uint8Array(5)), undefined);
});

test('toRgba expands 1, 2 and 4 byte pixels', () => {
	const px = (bytesPerElement: 1 | 2 | 4, ...bytes: number[]) =>
		toRgba({ width: 1, height: 1, bytesPerElement, pixels: Uint8Array.from(bytes), placeholder: false });
	assert.deepEqual([...px(1, 9)], [9, 9, 9, 255]);
	assert.deepEqual([...px(2, 9, 200)], [9, 9, 9, 200]);
	assert.deepEqual([...px(4, 1, 2, 3, 4)], [1, 2, 3, 4]);
});

const dir = process.env.MII_FFLRES ?? '/Users/ewan/Documents/Mii-assets';
const names = ['FFLResHigh', 'FFLResMiddle', 'FFLResHighLG', 'FFLResMiddleLG'];
const opts = { skip: !existsSync(`${dir}/FFLResHigh.dat`) && 'local FFLRes archives not present' };

test('every texture in the local archives fits the layout rule, except the 8x8 stand-ins', opts, async () => {
	for (const name of names) {
		const r = readArchive(new Uint8Array(readFileSync(`${dir}/${name}.dat`)));
		assert.ok(r.ok);
		let real = 0;
		for (const rec of r.archive.textures) {
			if (rec.compressedSize === 0) continue;
			const inflated: Uint8Array = (await inflateRecord(r.archive, rec))!;
			const t: TextureTrailer = textureTrailer(inflated)!;
			const l = textureLayout(t, inflated.length);
			assert.ok(l, `${name}: unknown element selector`);
			assert.equal(l.pitch * l.paddedHeight * l.bytesPerElement, l.levelBytes, `${name}: ${t.width}x${t.height}`);
			if (!l.placeholder) real++;
			const d = decodeTexture(inflated);
			assert.ok(d && d.pixels.length === t.width * t.height * l.bytesPerElement);
		}
		assert.ok(real > 150, `${name}: expected most textures to be real, got ${real}`);
	}
});

test('de-tiling reduces the sharp horizontal steps in every RGBA texture', opts, async () => {
	// A weak but honest check: these masks are mostly flat colour with hard edges,
	// so a smoothness ratio cannot prove the layout. That was done by eye (docs/ffra.md).
	const r = readArchive(new Uint8Array(readFileSync(`${dir}/FFLResHigh.dat`)));
	assert.ok(r.ok);
	const steps = (rgba: Uint8Array, w: number, h: number): number => {
		let n = 0;
		for (let y = 0; y < h; y++)
			for (let x = 1; x < w; x++) {
				let d = 0;
				for (let c = 0; c < 4; c++) d += Math.abs(rgba[(y * w + x) * 4 + c] - rgba[(y * w + x - 1) * 4 + c]);
				if (d > 96) n++;
			}
		return n / (w * h);
	};
	let checked = 0;
	for (const rec of r.archive.textures) {
		if (rec.compressedSize === 0) continue;
		const inflated: Uint8Array = (await inflateRecord(r.archive, rec))!;
		const t: TextureTrailer = textureTrailer(inflated)!;
		const l = textureLayout(t, inflated.length)!;
		if (l.placeholder || l.bytesPerElement !== 4 || t.width < 64) continue;
		const tiled = toRgba(decodeTexture(inflated)!);
		// The same bytes read as if they were already linear rows.
		const linear = new Uint8Array(t.width * t.height * 4);
		for (let y = 0; y < t.height; y++) linear.set(inflated.subarray(y * l.pitch * 4, y * l.pitch * 4 + t.width * 4), y * t.width * 4);
		const after = steps(tiled, t.width, t.height);
		const before = steps(linear, t.width, t.height);
		assert.ok(after <= before, `${t.width}x${t.height}: linear ${before.toFixed(4)}, de-tiled ${after.toFixed(4)}`);
		checked++;
	}
	assert.ok(checked >= 100, `checked only ${checked} RGBA textures`);
});
