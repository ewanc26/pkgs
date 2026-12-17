/**
 * Reads the members of a Bluesky list. Uses the public AppView, so no sign-in
 * is needed for a public list.
 */

export const PUBLIC_APPVIEW = 'https://public.api.bsky.app';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const BSKY_LIST_URL = /^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/?#]+)\/lists\/([^/?#]+)/;
const AT_LIST_URI = /^at:\/\/([^/]+)\/app\.bsky\.graph\.list\/([^/?#]+)$/;

export interface ListReference {
	/** The list owner's DID. */
	actor: string;
	/** The list record key (TID). */
	rkey: string;
}

/**
 * Parses a `bsky.app` list URL or an `at://` list URI. An actor given as a
 * handle must be resolved to a DID with `resolveActor`.
 */
export function parseListInput(input: string): { actor: string; rkey: string; needsResolve: boolean } {
	const trimmed = input.trim();
	const fromUrl = BSKY_LIST_URL.exec(trimmed);
	const fromUri = AT_LIST_URI.exec(trimmed);
	const match = fromUrl ?? fromUri;
	if (!match) {
		throw new Error(`Not a Bluesky list URL or at:// list URI: "${input}"`);
	}
	const actor = decodeURIComponent(match[1]);
	const rkey = match[2];
	return { actor, rkey, needsResolve: !actor.startsWith('did:') };
}

export async function resolveHandle(handle: string, fetchFn: FetchLike = fetch): Promise<string> {
	const url = `${PUBLIC_APPVIEW}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`;
	const res = await fetchFn(url, { headers: { accept: 'application/json' } });
	if (!res.ok) throw new Error(`Could not resolve handle "${handle}" (HTTP ${res.status})`);
	const body = (await res.json()) as { did?: unknown };
	if (typeof body.did !== 'string') throw new Error(`No DID returned for handle "${handle}"`);
	return body.did;
}

/** Turns a list URL or URI into the `at://` URI of the list record. */
export async function resolveListUri(input: string, fetchFn: FetchLike = fetch): Promise<string> {
	const parsed = parseListInput(input);
	const did = parsed.needsResolve ? await resolveHandle(parsed.actor, fetchFn) : parsed.actor;
	return `at://${did}/app.bsky.graph.list/${parsed.rkey}`;
}

interface GetListPage {
	items?: Array<{ subject?: { did?: unknown } }>;
	cursor?: unknown;
}

/** Every member DID of a list, following pagination. */
export async function fetchListMemberDids(listUri: string, fetchFn: FetchLike = fetch): Promise<Set<string>> {
	const dids = new Set<string>();
	let cursor: string | undefined;
	do {
		const params = new URLSearchParams({ list: listUri, limit: '100' });
		if (cursor) params.set('cursor', cursor);
		const res = await fetchFn(`${PUBLIC_APPVIEW}/xrpc/app.bsky.graph.getList?${params}`, {
			headers: { accept: 'application/json' },
		});
		if (!res.ok) throw new Error(`Could not read list ${listUri} (HTTP ${res.status})`);
		const page = (await res.json()) as GetListPage;
		for (const item of page.items ?? []) {
			const did = item.subject?.did;
			if (typeof did === 'string') dids.add(did);
		}
		cursor = typeof page.cursor === 'string' ? page.cursor : undefined;
	} while (cursor);
	return dids;
}
