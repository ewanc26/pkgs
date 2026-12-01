import { resolveIdentity as resolveIdentityCore } from '@ewanc26/croft-click-core';
import { Client } from '@atproto/lex';
import { app } from '@bsky/sdk/lexicons';
import type { ResolvedIdentity } from './types.js';
import { cache } from './cache.js';

const XRPC_TIMEOUT = 8_000;
const IDENTITY_TIMEOUT = 5_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms);
		promise.then(
			(value) => { clearTimeout(timer); resolve(value); },
			(err) => { clearTimeout(timer); reject(err); }
		);
	});
}

export function createAgent(service: string, fetchFn?: typeof fetch): Client {
	const wrappedFetch = fetchFn
		? async (url: URL | RequestInfo, init?: RequestInit) => {
				const urlStr = url instanceof URL ? url.toString() : url;
				const response = await fetchFn(urlStr, init);
				const headers = new Headers(response.headers);
				if (!headers.has('content-type')) {
					headers.set('content-type', 'application/json');
				}
				return new Response(response.body, {
					status: response.status,
					statusText: response.statusText,
					headers
				});
			}
		: undefined;

	return new Client({ service, fetch: wrappedFetch });
}

export const constellationAgent = createAgent('https://constellation.microcosm.blue');
export const defaultAgent = createAgent('https://public.api.bsky.app');

let resolvedAgent: Client | null = null;
let pdsAgent: Client | null = null;

export async function resolveIdentity(
	did: string,
	fetchFn?: typeof fetch
): Promise<ResolvedIdentity> {
	const cacheKey = `identity:${did}`;
	const cached = cache.get<ResolvedIdentity>(cacheKey);
	if (cached) return cached;

	const data = await resolveIdentityCore(did, { fetch: fetchFn });
	cache.set(cacheKey, data);
	return data;
}

export async function getPublicAgent(did: string, fetchFn?: typeof fetch): Promise<Client> {
	if (resolvedAgent) return resolvedAgent;

	try {
		try {
			await withTimeout(
				constellationAgent.call(app.bsky.actor.getProfile.main as any, { actor: did }),
				XRPC_TIMEOUT
			);
			resolvedAgent = constellationAgent;
			return resolvedAgent;
		} catch {
			// fall through
		}

		const resolved = await resolveIdentity(did, fetchFn);
		resolvedAgent = createAgent(resolved.pds, fetchFn);
		return resolvedAgent;
	} catch {
		resolvedAgent = defaultAgent;
		return resolvedAgent;
	}
}

export async function getPDSAgent(did: string, fetchFn?: typeof fetch): Promise<Client> {
	if (pdsAgent) return pdsAgent;
	const resolved = await resolveIdentity(did, fetchFn);
	pdsAgent = createAgent(resolved.pds, fetchFn);
	return pdsAgent;
}

export async function withFallback<T>(
	did: string,
	operation: (agent: Client) => Promise<T>,
	usePDSFirst = false,
	fetchFn?: typeof fetch
): Promise<T> {
	const defaultAgentFn = () =>
		fetchFn ? createAgent('https://public.api.bsky.app', fetchFn) : Promise.resolve(defaultAgent);

	const agents = usePDSFirst
		? [() => getPDSAgent(did, fetchFn), defaultAgentFn]
		: [defaultAgentFn, () => getPDSAgent(did, fetchFn)];

	let lastError: any;
	for (const getAgent of agents) {
		try {
			const agent = await getAgent();
			return await withTimeout(operation(agent), XRPC_TIMEOUT);
		} catch (error) {
			lastError = error;
		}
	}
	throw lastError;
}

export function resetAgents(): void {
	resolvedAgent = null;
	pdsAgent = null;
}
