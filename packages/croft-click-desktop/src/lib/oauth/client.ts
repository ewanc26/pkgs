import { invoke } from '@tauri-apps/api/core';
import { JoseKey } from '@atproto/jwk-jose';
import { hydrateSession, serializeSession } from './session';
import {
	OAuthClient,
	TokenInvalidError,
	TokenRefreshError,
	TokenRevokedError,
	type OAuthSession,
	type SessionStore,
	type StateStore
} from '@atproto/oauth-client';
import { Client } from '@atproto/lex';
import { resolveIdentity } from '@ewanc26/croft-click-core';
import { OAUTH_PORT, OAUTH_SCOPE, loopbackClientMetadata, scopeCovers } from '../config/oauth';
import { openExternalUrl } from '../files/read';
import { secretStore } from '../keychain/storage';

export interface IdentityConfig {
	plcUrl?: string;
	handleResolver?: string;
}

let identityConfig: IdentityConfig = {};

/**
 * Point identity resolution at a local test network such as Atmosphere in a
 * Box. Called with values read from ATPROTO_PLC_URL and ATPROTO_HANDLE_RESOLVER.
 */
export function configureOAuthIdentity(next: IdentityConfig): void {
	const plcUrl = next.plcUrl?.trim() || undefined;
	const handleResolver = next.handleResolver?.trim() || undefined;
	if (plcUrl !== identityConfig.plcUrl || handleResolver !== identityConfig.handleResolver) {
		identityConfig = { plcUrl, handleResolver };
		oauthClient = null;
	}
}

function hasCustomIdentity(): boolean {
	return Boolean(identityConfig.plcUrl || identityConfig.handleResolver);
}

const INDEX_KEY = 'oauth:index';
const STATE_PREFIX = 'oauth:state:';
const SESSION_PREFIX = 'oauth:session:';
const LISTEN_TIMEOUT_MS = 5 * 60 * 1000;

interface KnownAccount {
	did: string;
	handle?: string;
}

interface OAuthIndex {
	active: string | null;
	known: KnownAccount[];
}

export interface DesktopSession {
	client: Client;
	did: string;
	handle?: string;
	session: OAuthSession;
}

export class SavedSignInExpiredError extends Error {
	constructor(message = 'Your saved sign-in has expired or was revoked. Sign in again.') {
		super(message);
		this.name = 'SavedSignInExpiredError';
	}
}

function sessionKey(did: string): string {
	return `${SESSION_PREFIX}${did}`;
}

async function loadIndex(): Promise<OAuthIndex> {
	let raw: string | null;
	try {
		raw = await secretStore.get(INDEX_KEY);
	} catch {
		raw = null;
	}
	if (!raw) return { active: null, known: [] };
	try {
		const value = JSON.parse(raw) as Partial<OAuthIndex>;
		const known = Array.isArray(value.known)
			? value.known.filter(
					(entry): entry is KnownAccount =>
						typeof entry === 'object' &&
						entry !== null &&
						typeof (entry as KnownAccount).did === 'string'
				)
			: [];
		return {
			active: typeof value.active === 'string' ? value.active : null,
			known
		};
	} catch {
		return { active: null, known: [] };
	}
}

async function saveIndex(index: OAuthIndex): Promise<void> {
	await secretStore.set(INDEX_KEY, JSON.stringify(index));
}

async function removeKnownAccount(did: string): Promise<void> {
	const index = await loadIndex();
	const next: OAuthIndex = {
		active: index.active === did ? null : index.active,
		known: index.known.filter((entry) => entry.did !== did)
	};
	await saveIndex(next);
}

// OAuth state is short-lived and not secret, but it lives in the keychain
// too so no plain files are created.
const states = new Map<string, unknown>();
const stateStore: StateStore = {
	async set(key, value) {
		states.set(key, value);
		try {
			await secretStore.set(`${STATE_PREFIX}${key}`, JSON.stringify(value));
		} catch {
			// In-memory state is enough for the current sign-in attempt.
		}
	},
	async get(key) {
		if (states.has(key)) return states.get(key) as never;
		try {
			const raw = await secretStore.get(`${STATE_PREFIX}${key}`);
			if (!raw) return undefined;
			const value = JSON.parse(raw);
			states.set(key, value);
			return value as never;
		} catch {
			return undefined;
		}
	},
	async del(key) {
		states.delete(key);
		try {
			await secretStore.del(`${STATE_PREFIX}${key}`);
		} catch {
			// Best effort.
		}
	}
};

/**
 * Sessions are stored in the keychain as JSON. The DPoP key is a JoseKey
 * whose private JWK is serialisable, and is rebuilt into a key instance on
 * read so the OAuth client can sign DPoP proofs after a restart.
 */
const sessionStore: SessionStore = {
	async set(sub, session) {
		await secretStore.set(sessionKey(sub), await serializeSession(session));
	},
	async get(sub) {
		const raw = await secretStore.get(sessionKey(sub));
		if (!raw) return undefined;
		return (await hydrateSession(raw)) as never;
	},
	async del(sub) {
		await secretStore.del(sessionKey(sub));
	}
};

let oauthClient: OAuthClient | null = null;

function getOAuthClient(): OAuthClient {
	if (!oauthClient) {
		oauthClient = new OAuthClient({
			clientMetadata: loopbackClientMetadata(),
			responseMode: 'query',
			stateStore,
			sessionStore,
			handleResolver: identityConfig.handleResolver ?? 'https://public.api.bsky.app',
			plcDirectoryUrl: identityConfig.plcUrl,
			allowHttp: hasCustomIdentity(),
			runtimeImplementation: {
				createKey: (algorithms) => JoseKey.generate(algorithms),
				getRandomValues: (length) => crypto.getRandomValues(new Uint8Array(length)),
				digest: async (data, algorithm) => {
					const name = algorithm.name.startsWith('SHA-')
						? algorithm.name
						: `SHA-${algorithm.name.replace(/^sha-?/i, '')}`;
					const hash = await crypto.subtle.digest(name, data as BufferSource);
					return new Uint8Array(hash);
				},
				requestLock: navigator.locks
					? (name, fn) => navigator.locks.request(name, { mode: 'exclusive' }, () => fn())
					: undefined
			}
		});
	}
	return oauthClient;
}

export interface SignInOptions {
	/** Called with the PDS authorisation URL before the browser opens. */
	onAuthUrl?: (url: string) => void;
}

/** Find an account's DID, handle and PDS. Needs no sign-in. */
export async function resolveAccount(
	input: string
): Promise<{ did: string; handle: string; pds: string }> {
	try {
		return await resolveIdentity(input, {
			plcUrl: identityConfig.plcUrl,
			handleResolver: identityConfig.handleResolver,
			resolverBase: hasCustomIdentity() ? null : undefined
		});
	} catch (error) {
		// Keep the cause for diagnostics, but give the UI a recognisable message.
		throw new Error(
			`Could not find that account: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error }
		);
	}
}

export async function signIn(
	identifier: string,
	options: SignInOptions = {}
): Promise<DesktopSession> {
	const input = identifier.trim().replace(/^@/, '');
	if (!input) throw new Error('Enter your handle or DID.');

	const identity = await resolveAccount(input);

	const handle = identity.handle && identity.handle !== identity.did ? identity.handle : undefined;
	const authClient = getOAuthClient();
	const authUrl = await authClient.authorize(identity.did, { scope: OAUTH_SCOPE });

	await invoke<void>('oauth_listen_start', {
		port: OAUTH_PORT,
		timeoutMs: LISTEN_TIMEOUT_MS
	});

	try {
		options.onAuthUrl?.(authUrl.toString());
		await openExternalUrl(authUrl.toString());
		const query = await invoke<string>('oauth_listen_wait', { port: OAUTH_PORT });
		const params = new URLSearchParams(query);
		const { session } = await authClient.callback(params);
		const tokenInfo = await session.getTokenInfo(false);
		if (!scopeCovers(tokenInfo.scope ?? '')) {
			await authClient.revoke(session.did).catch(() => undefined);
			throw new Error(
				'The sign-in did not grant all the permissions the desktop app needs. Try again and approve every permission.'
			);
		}
		const index = await loadIndex();
		const known = index.known.some((entry) => entry.did === session.did)
			? index.known.map((entry) =>
					entry.did === session.did ? { did: session.did, handle } : entry
				)
			: [...index.known, { did: session.did, handle }];
		await saveIndex({ active: session.did, known });
		return { client: new Client(session), did: session.did, handle, session };
	} catch (error) {
		await invoke<void>('oauth_listen_cancel', { port: OAUTH_PORT }).catch(() => undefined);
		await cleanupFailedSignIn(identity.did).catch(() => undefined);
		throw error;
	}
}

async function cleanupFailedSignIn(did: string): Promise<void> {
	const index = await loadIndex();
	if (index.active === did) return;
	await secretStore.del(sessionKey(did)).catch(() => undefined);
	const known = index.known.filter((entry) => entry.did !== did);
	if (known.length !== index.known.length) {
		await saveIndex({ active: index.active, known });
	}
}

export async function cancelSignIn(): Promise<void> {
	await invoke<void>('oauth_listen_cancel', { port: OAUTH_PORT });
}

function isExpiredSessionError(error: unknown): boolean {
	if (
		error instanceof TokenInvalidError ||
		error instanceof TokenRefreshError ||
		error instanceof TokenRevokedError
	) {
		return true;
	}
	const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
	return (
		message.includes('no session') ||
		message.includes('session not found') ||
		message.includes('invalid session') ||
		message.includes('session expired') ||
		message.includes('session revoked') ||
		message.includes('invalid_grant')
	);
}

export async function restoreSession(): Promise<DesktopSession | null> {
	const index = await loadIndex();
	if (!index.active) return null;
	const known = index.known.find((entry) => entry.did === index.active);
	const authClient = getOAuthClient();
	try {
		const session = await authClient.restore(index.active);
		const tokenInfo = await session.getTokenInfo(false);
		if (!scopeCovers(tokenInfo.scope ?? '')) {
			await authClient.revoke(index.active).catch(() => undefined);
			await forgetAccount(index.active);
			throw new SavedSignInExpiredError(
				'Your saved sign-in does not include all the permissions this app needs. Sign in again.'
			);
		}
		return {
			client: new Client(session),
			did: session.did,
			handle: known?.handle,
			session
		};
	} catch (error) {
		if (error instanceof SavedSignInExpiredError) throw error;
		if (isExpiredSessionError(error)) {
			await forgetAccount(index.active).catch(() => undefined);
			throw new SavedSignInExpiredError();
		}
		throw error;
	}
}

async function forgetAccount(did: string): Promise<void> {
	await secretStore.del(sessionKey(did)).catch(() => undefined);
	const index = await loadIndex();
	await saveIndex({
		active: index.active === did ? null : index.active,
		known: index.known.filter((entry) => entry.did !== did)
	});
}

export async function signOut(): Promise<void> {
	const index = await loadIndex();
	const authClient = getOAuthClient();
	if (index.active) {
		try {
			await authClient.revoke(index.active);
		} catch {
			// Revocation is best effort; local keychain data is cleared below.
		}
	}
	const errors: string[] = [];
	const dids = new Set<string>(index.known.map((entry) => entry.did));
	if (index.active) dids.add(index.active);
	for (const did of dids) {
		try {
			await secretStore.del(sessionKey(did));
		} catch (error) {
			errors.push(error instanceof Error ? error.message : String(error));
		}
	}
	states.clear();
	try {
		await secretStore.del(INDEX_KEY);
	} catch (error) {
		errors.push(error instanceof Error ? error.message : String(error));
	}
	if (errors.length > 0) {
		throw new Error(
			`Some saved sign-in data could not be removed from the keychain: ${errors.join('; ')}`
		);
	}
}

export function resetOAuthClientForTests(): void {
	oauthClient = null;
	states.clear();
}

export { stateStore, sessionStore };
