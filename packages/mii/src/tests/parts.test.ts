import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { RANGES } from '../data/ranges.js';
import { MOLE_TEXTURE, inflateRecord, readArchive, textureIndex, textureLayout, textureTrailer, type TexturePart } from '../render/index.js';

test('textureIndex: base plus style, with style 0 meaning "none" where the texture run starts at 1', () => {
	assert.equal(textureIndex('eyes', 0), 135);
	assert.equal(textureIndex('eyes', 27), 162);
	assert.equal(textureIndex('mouth', 19), 275);
	assert.equal(textureIndex('nose', 1), 300);
	assert.equal(textureIndex('eyebrows', 0), 197);
	assert.equal(textureIndex('wrinkles', 0), undefined);
	assert.equal(textureIndex('wrinkles', 1), 222);
	assert.equal(textureIndex('makeup', 11), 244);
	assert.equal(textureIndex('glasses', 8), 253);
	assert.equal(textureIndex('mustache', 2), 295);
	assert.equal(textureIndex('eyes', -1), undefined);
	assert.equal(textureIndex('eyes', 1.5), undefined);
	assert.equal(MOLE_TEXTURE, 255);
});

const dir = process.env.MII_FFLRES ?? '/Users/ewan/Documents/Mii-assets';
const opts = { skip: !existsSync(`${dir}/FFLResHigh.dat`) && 'local FFLRes archives not present' };

/** Expected size of each part's texture, from the runs seen in the archive. */
const GEOMETRY: Record<TexturePart, { width: number; height: number; path: string; except?: Record<number, string> }> = {
	eyes: { width: 76, height: 64, path: 'eyes.style' },
	eyebrows: { width: 144, height: 128, path: 'eyebrows.style', except: { 6: '128x114', 23: 'placeholder' } },
	nose: { width: 96, height: 96, path: 'nose.style' },
	mouth: { width: 88, height: 64, path: 'mouth.style' },
	wrinkles: { width: 96, height: 192, path: 'face.wrinkles' },
	makeup: { width: 96, height: 192, path: 'face.makeup' },
	glasses: { width: 128, height: 128, path: 'glasses.style' },
	mustache: { width: 64, height: 128, path: 'facialHair.mustache' }
};

for (const name of ['FFLResHigh', 'FFLResMiddle', 'FFLResHighLG', 'FFLResMiddleLG']) {
	test(`${name}: every Wii U style resolves to a texture of the part's size`, opts, async () => {
		const r = readArchive(new Uint8Array(readFileSync(`${dir}/${name}.dat`)));
		assert.ok(r.ok);
		const describe = async (index: number): Promise<string> => {
			const rec = r.archive.textures[index];
			if (!rec || rec.compressedSize === 0) return 'empty';
			const inflated: Uint8Array = (await inflateRecord(r.archive, rec))!;
			const t = textureTrailer(inflated)!;
			return textureLayout(t, inflated.length)!.placeholder ? 'placeholder' : `${t.width}x${t.height}`;
		};
		for (const [part, g] of Object.entries(GEOMETRY) as Array<[TexturePart, (typeof GEOMETRY)[TexturePart]]>) {
			const range = RANGES.wiiu[g.path];
			for (let style = range.min; style <= range.max; style++) {
				const index = textureIndex(part, style);
				if (index === undefined) continue; // "none"
				const want = g.except?.[style] ?? `${g.width}x${g.height}`;
				assert.equal(await describe(index), want, `${name}: ${part} style ${style} (slot ${index})`);
			}
		}
		assert.equal(await describe(MOLE_TEXTURE), '32x32');
	});
}
