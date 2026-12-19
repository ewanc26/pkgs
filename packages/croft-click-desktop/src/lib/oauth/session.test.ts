import { describe, expect, it } from 'vitest';
import { JoseKey } from '@atproto/jwk-jose';
import { hydrateSession, serializeSession } from './session';

const tokenSet = {
	iss: 'https://pds.test',
	sub: 'did:plc:alice',
	aud: 'https://pds.test',
	scope: 'atproto',
	refresh_token: 'refresh-token',
	access_token: 'access-token',
	token_type: 'DPoP',
	expires_at: '2030-01-01T00:00:00.000Z'
};

describe('OAuth session storage serialisation', () => {
	it('round-trips a session and keeps signing DPoP proofs with the saved key', async () => {
		const key = await JoseKey.generate(['ES256']);
		const raw = await serializeSession({ dpopKey: key, authMethod: 'none', tokenSet });
		expect(raw).toContain('"jwk"');
		expect(raw).not.toContain('cryptoKeyPair');

		const restored = await hydrateSession(raw);
		const restoredKey = restored.dpopKey as JoseKey;
		expect(typeof restoredKey.createJwt).toBe('function');
		expect(restored.tokenSet).toEqual(tokenSet);
		expect(restored.authMethod).toBe('none');

		const proof = await restoredKey.createJwt(
			{ alg: 'ES256' },
			{ sub: 'did:plc:alice', jti: 'one' }
		);
		expect(proof.split('.')).toHaveLength(3);
	});

	it('rejects corrupt keychain data plainly', async () => {
		await expect(hydrateSession('{not json')).rejects.toThrow(/unreadable/i);
		await expect(hydrateSession('[]')).rejects.toThrow(/unreadable/i);
		await expect(
			hydrateSession(JSON.stringify({ dpopKey: { jwk: { kty: 'EC' } } }))
		).rejects.toThrow(/unreadable/i);
	});
});
