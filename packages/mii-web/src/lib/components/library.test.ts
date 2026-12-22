import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../library/store.ts';
import FaceLibrary from './FaceLibrary.svelte';

/** A table of empty slots with the right magic: readable, holds nothing. */
function emptyLibrary(): Uint8Array {
	const bytes = new Uint8Array(0x49a0);
	bytes.set(new TextEncoder().encode('FFRA'), 0);
	new DataView(bytes.buffer).setUint32(4, 0x00070000);
	return bytes;
}

let mounted: ReturnType<typeof mount>[] = [];
const settle = async () => {
	for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
	flushSync();
};
function render(store = memoryStore(), onchange = vi.fn()) {
	const target = document.createElement('div');
	document.body.appendChild(target);
	mounted.push(mount(FaceLibrary, { target, props: { store, onchange } }));
	flushSync();
	return { target, store, onchange };
}
function choose(target: HTMLElement, bytes: Uint8Array) {
	const input = target.querySelector<HTMLInputElement>('input[type=file]')!;
	const file = new File([bytes as BlobPart], 'FFLResHigh.dat');
	file.arrayBuffer = async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
	Object.defineProperty(input, 'files', { value: [file], configurable: true });
	input.dispatchEvent(new Event('change', { bubbles: true }));
}
afterEach(() => {
	mounted.forEach((m) => unmount(m));
	mounted = [];
	document.body.innerHTML = '';
});

describe('FaceLibrary', () => {
	it('says plainly that the file stays in the browser', () => {
		const { target } = render();
		expect(target.textContent).toContain('never uploaded to a server or saved to your PDS');
	});

	it('rejects a file that is not a face library and keeps nothing', async () => {
		const { target, store, onchange } = render();
		choose(target, new TextEncoder().encode('this is not a face library, just some text bytes'.repeat(4)));
		await settle();
		expect(target.querySelector('[role=alert]')?.textContent).toContain('doesn’t look like a face library');
		expect(await store.load()).toBeUndefined();
		expect(onchange).not.toHaveBeenCalled();
	});

	it('accepts a readable library, keeps it in the store and reports it', async () => {
		const { target, store, onchange } = render();
		choose(target, emptyLibrary());
		await settle();
		expect(onchange).toHaveBeenCalledOnce();
		expect(target.textContent).toContain('Loaded');
		expect((await store.load())?.length).toBe(0x49a0);
	});

	it('restores a saved library on mount, and forgets it on request', async () => {
		const store = memoryStore();
		await store.save(emptyLibrary());
		const { target, onchange } = render(store);
		await settle();
		expect(onchange).toHaveBeenCalledOnce();
		target.querySelector<HTMLButtonElement>('button')!.click();
		await settle();
		expect(await store.load()).toBeUndefined();
		expect(onchange).toHaveBeenLastCalledWith(undefined);
		expect(target.querySelector('input[type=file]')).not.toBeNull();
	});
});
