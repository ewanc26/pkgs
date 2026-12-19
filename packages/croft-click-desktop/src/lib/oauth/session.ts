import { JoseKey } from '@atproto/jwk-jose';

/**
 * Sessions live in the OS keychain as JSON. The DPoP key is a JoseKey, which
 * keeps its private JWK in a serialisable property; the OAuth client needs a
 * live key instance for signing, so it is rebuilt on read.
 */
export async function serializeSession(session: unknown): Promise<string> {
	return JSON.stringify(session);
}

export async function hydrateSession(raw: string): Promise<Record<string, unknown>> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new Error('The saved sign-in data in the keychain is unreadable. Sign in again.');
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error('The saved sign-in data in the keychain is unreadable. Sign in again.');
	}
	const session = parsed as Record<string, unknown>;
	const dpop = session.dpopKey;
	if (dpop && typeof dpop === 'object' && !('createJwt' in dpop)) {
		const keyRecord = dpop as { jwk?: unknown };
		const jwk =
			keyRecord.jwk && typeof keyRecord.jwk === 'object'
				? keyRecord.jwk
				: (dpop as Record<string, unknown>);
		try {
			session.dpopKey = await JoseKey.fromJWK(jwk as Record<string, unknown>);
		} catch {
			throw new Error('The saved sign-in data in the keychain is unreadable. Sign in again.');
		}
	}
	return session;
}
