import { Client, type Agent } from '@atproto/lex';
import { com } from '@bsky/sdk/lexicons';
import type { Transport } from './repo.js';

/** A signed-in session: an `OAuthSession`, or any agent that knows its DID. */
export interface MiiSession extends Agent {
	readonly did: `did:${string}:${string}`;
}

/** Build a Transport on the same `@atproto/lex` client the other pkgs tools use. */
export function createTransport(session: MiiSession): Transport {
	const client = new Client(session) as unknown as { call(method: unknown, params: unknown): Promise<any> };
	return {
		did: session.did,
		call: (method, params) => client.call((com.atproto.repo as Record<string, unknown>)[method], params),
		async uploadBlob(bytes, mimeType) {
			const res = await session.fetchHandler('/xrpc/com.atproto.repo.uploadBlob', {
				method: 'POST',
				headers: { 'Content-Type': mimeType },
				body: bytes as never
			});
			if (!res.ok) throw new Error(`blob upload failed: ${res.status}`);
			return ((await res.json()) as { blob: unknown }).blob;
		}
	};
}
