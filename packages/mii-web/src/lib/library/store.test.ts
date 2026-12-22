import { describe, expect, it } from 'vitest';
import { inspectArchive, memoryStore } from './store.ts';

describe('memoryStore', () => {
	it('keeps, returns and forgets the bytes', async () => {
		const store = memoryStore();
		expect(await store.load()).toBeUndefined();
		await store.save(Uint8Array.of(1, 2, 3));
		expect([...(await store.load())!]).toEqual([1, 2, 3]);
		await store.clear();
		expect(await store.load()).toBeUndefined();
	});
});

describe('inspectArchive', () => {
	it('rejects files that are not a face library, with a reason', () => {
		expect(inspectArchive(new Uint8Array(0)).ok).toBe(false);
		expect(inspectArchive(new TextEncoder().encode('not an archive at all, just text'.repeat(8))).ok).toBe(false);
	});

	it('accepts a table of empty slots and counts what is present', () => {
		const bytes = new Uint8Array(0x49a0);
		bytes.set(new TextEncoder().encode('FFRA'), 0);
		new DataView(bytes.buffer).setUint32(4, 0x00070000);
		const r = inspectArchive(bytes);
		expect(r.ok).toBe(true);
		if (r.ok) expect([r.value.textures, r.value.shapes, r.value.size]).toEqual([0, 0, 0x49a0]);
	});
});
