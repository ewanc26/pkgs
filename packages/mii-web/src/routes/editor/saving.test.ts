import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Transport } from '@ewanc26/mii';

// An in-memory account: nothing here signs in or reaches a server.
const DID = 'did:plc:testtesttesttesttesttest';
const store = new Map<string, any>();
let writes = 0;
const uriOf = (p: any) => `at://${DID}/${p.collection}/${p.rkey}`;
const transport = {
	did: DID,
	async uploadBlob() {
		throw new Error('not used');
	},
	async call(method: string, p: any) {
		const uri = uriOf(p);
		if (method === 'putRecord') {
			const cid = `cid${++writes}`;
			store.set(uri, { uri, cid, value: structuredClone(p.record) });
			return { uri, cid };
		}
		if (method === 'getRecord') {
			if (!store.has(uri)) throw new Error('RecordNotFound');
			return store.get(uri);
		}
		if (method === 'deleteRecord') return store.delete(uri), {};
		if (method === 'listRecords') return { records: [...store.values()].filter((r) => r.uri.includes(`/${p.collection}/`)) };
		throw new Error(`unexpected ${method}`);
	}
} as unknown as Transport;

vi.mock('#lib/core/oauth.js', () => ({ initOAuth: async () => ({}), signInWithOAuth: async () => {} }));
vi.mock('#lib/core/records.js', () => ({ transportOf: () => transport }));
const { default: Editor } = await import('./+page.svelte');

// jsdom has no modal dialogs; these stand in so the save step can open and close.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.open = false;
};

let page: ReturnType<typeof mount>;
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => !b.closest('dialog'));
const button = (text: string) => buttons().find((b) => b.textContent?.trim() === text);
async function press(text: string) {
	await vi.waitFor(() => expect(button(text)?.disabled, `“${text}” to be ready`).toBe(false));
	button(text)!.click();
	flushSync();
	// Saving asks first: confirm in the save step.
	if (text === 'Save' || text === 'Save changes') {
		const dialog = document.querySelector<HTMLDialogElement>('dialog.save-step');
		expect(dialog?.open, 'the save step to open').toBe(true);
		dialog!.querySelector<HTMLButtonElement>('.btn.primary')!.click();
		flushSync();
	}
}
const settled = (message: string) => vi.waitFor(() => expect(document.querySelector('.message')?.textContent).toBe(message));
function rename(name: string) {
	const input = document.querySelector<HTMLInputElement>('.fields input')!;
	input.value = name;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	flushSync();
}
const names = () => [...store.values()].map((r) => r.value.name).sort();

beforeEach(() => {
	store.clear();
	page = mount(Editor, { target: document.body });
	flushSync();
});
afterEach(() => {
	unmount(page);
	document.body.innerHTML = '';
});

it('updates the saved record after undoing past the save, instead of adding a second', async () => {
	rename('First');
	await press('Save');
	await settled('Saved as a new Mii.');
	await press('Undo');
	rename('Second');
	await press('Save changes');
	await settled('Saved.');
	expect(names()).toEqual(['Second']);
});

it('keeps separate records for separate Miis, through undo', async () => {
	rename('One');
	await press('Save');
	await settled('Saved as a new Mii.');
	await press('New');
	rename('Two');
	await press('Save');
	await settled('Saved as a new Mii.');
	expect(names()).toEqual(['One', 'Two']);

	// Back past the second Mii's name and the New press: this is the first Mii again.
	await press('Undo');
	await press('Undo');
	expect(document.querySelector<HTMLInputElement>('.fields input')!.value).toBe('One');
	rename('One again');
	await press('Save changes');
	await settled('Saved.');
	expect(names()).toEqual(['One again', 'Two']);
});

it('saves a new record when the one being edited has been deleted', async () => {
	rename('Gone');
	await press('Save');
	await settled('Saved as a new Mii.');
	await press('Delete');
	await press('Confirm delete');
	await settled('Deleted.');
	expect(store.size).toBe(0);
	await press('Undo');
	rename('Back');
	await press('Save');
	await settled('Saved as a new Mii.');
	expect(names()).toEqual(['Back']);
});

it('asks before saving, and names what changed since the last save', async () => {
	rename('First');
	await press('Save');
	await settled('Saved as a new Mii.');
	rename('Renamed');
	await vi.waitFor(() => expect(button('Save changes')?.disabled).toBe(false));
	button('Save changes')!.click();
	flushSync();
	const dialog = document.querySelector<HTMLDialogElement>('dialog.save-step')!;
	expect(dialog.open).toBe(true);
	await vi.waitFor(() => expect(dialog.querySelector('.what')?.textContent).toContain('Changed: Basics.'));
	expect(dialog.textContent).toContain('Before');
	// Keeping on editing saves nothing.
	[...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Keep editing')!.click();
	flushSync();
	expect(dialog.open).toBe(false);
	expect(names()).toEqual(['First']);
});
