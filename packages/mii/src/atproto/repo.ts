import { generateNextTID } from '@ewanc26/tid';
import type { Issue, Result } from '../model/result.js';
import type { Mii } from '../model/types.js';
import { CHARACTER_NSID, CURRENT_NSID, fromRecord, toRecord, type CharacterRecord, type ToRecordOptions } from './record.js';

/** What the helpers need from a signed-in session; `createTransport` builds one from an OAuth session. */
export interface Transport {
	did: string;
	/** An XRPC procedure/query from com.atproto.repo.*; returns the decoded body. */
	call(method: 'createRecord' | 'putRecord' | 'getRecord' | 'listRecords' | 'deleteRecord', params: Record<string, unknown>): Promise<any>;
	/** com.atproto.repo.uploadBlob with raw bytes; returns the blob object to embed in a record. */
	uploadBlob(bytes: Uint8Array, mimeType: string): Promise<unknown>;
}

export interface StoredCharacter {
	uri: string;
	cid: string;
	rkey: string;
	/** The parsed character, or why the record could not be read. */
	mii: Result<Mii>;
	createdAt?: string;
}

export interface PublishOptions extends ToRecordOptions {
	/** Composed PNG/WebP of the character; uploaded as a blob. Never a face-library asset. */
	renderImage?: { bytes: Uint8Array; mimeType: 'image/png' | 'image/webp' };
}

const rkeyOf = (uri: string): string => uri.slice(uri.lastIndexOf('/') + 1);

/** Write a character. `mii` is validated against its generation before anything is sent. */
export async function publish(t: Transport, mii: Mii, options: PublishOptions = {}): Promise<{ uri: string; cid: string; rkey: string }> {
	let render = options.render;
	if (options.renderImage) render = await t.uploadBlob(options.renderImage.bytes, options.renderImage.mimeType);
	const record = toRecord(mii, { ...options, render });
	const rkey = generateNextTID();
	const res = await t.call('putRecord', { repo: t.did, collection: CHARACTER_NSID, rkey, record, validate: false });
	if (!res?.uri || !res?.cid) throw new Error('the PDS returned no URI/CID for the new character');
	return { uri: res.uri, cid: res.cid, rkey };
}

/** Replace an existing character in place (same rkey). */
export async function update(t: Transport, rkey: string, mii: Mii, options: PublishOptions = {}): Promise<{ uri: string; cid: string }> {
	let render = options.render;
	if (options.renderImage) render = await t.uploadBlob(options.renderImage.bytes, options.renderImage.mimeType);
	const record = toRecord(mii, { ...options, render });
	const res = await t.call('putRecord', { repo: t.did, collection: CHARACTER_NSID, rkey, record, validate: false });
	if (!res?.uri || !res?.cid) throw new Error('the PDS returned no URI/CID');
	return { uri: res.uri, cid: res.cid };
}

function stored(entry: { uri: string; cid: string; value: unknown }): StoredCharacter {
	const value = entry.value as Partial<CharacterRecord> | undefined;
	return { uri: entry.uri, cid: entry.cid, rkey: rkeyOf(entry.uri), mii: fromRecord(entry.value), createdAt: value?.createdAt };
}

/** The account's characters, newest key first. Pages through the whole collection. */
export async function list(t: Transport): Promise<StoredCharacter[]> {
	const out: StoredCharacter[] = [];
	let cursor: string | undefined;
	do {
		const page = await t.call('listRecords', { repo: t.did, collection: CHARACTER_NSID, limit: 100, cursor });
		const records = (page?.records ?? []) as Array<{ uri: string; cid: string; value: unknown }>;
		out.push(...records.map(stored));
		cursor = records.length ? page.cursor : undefined;
	} while (cursor);
	return out;
}

export async function get(t: Transport, rkey: string): Promise<StoredCharacter> {
	const res = await t.call('getRecord', { repo: t.did, collection: CHARACTER_NSID, rkey });
	return stored(res);
}

/** Delete a character; if it was the current one, the pointer is removed too. */
export async function remove(t: Transport, rkey: string): Promise<void> {
	const uri = `at://${t.did}/${CHARACTER_NSID}/${rkey}`;
	const cur = await getCurrentRef(t);
	await t.call('deleteRecord', { repo: t.did, collection: CHARACTER_NSID, rkey });
	if (cur?.uri === uri) await t.call('deleteRecord', { repo: t.did, collection: CURRENT_NSID, rkey: 'self' });
}

async function getCurrentRef(t: Transport): Promise<{ uri: string; cid: string } | undefined> {
	try {
		const res = await t.call('getRecord', { repo: t.did, collection: CURRENT_NSID, rkey: 'self' });
		const ref = res?.value?.character;
		return ref && typeof ref.uri === 'string' ? ref : undefined;
	} catch {
		return undefined;
	}
}

/** Mark a stored character as "my Mii" with a strong reference. */
export async function setCurrent(t: Transport, character: { uri: string; cid: string }): Promise<void> {
	await t.call('putRecord', {
		repo: t.did,
		collection: CURRENT_NSID,
		rkey: 'self',
		record: { $type: CURRENT_NSID, character: { uri: character.uri, cid: character.cid } },
		validate: false
	});
}

/** The strong reference of the current character, if one is set. */
export const getCurrent = getCurrentRef;

export type { Issue };
