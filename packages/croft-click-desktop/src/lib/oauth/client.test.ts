import { describe, expect, it } from 'vitest';
import { JoseKey } from '@atproto/jwk-jose';
import { OAuthClient } from '@atproto/oauth-client';
import { loopbackClientMetadata } from '../config/oauth';

describe('OAuth client setup', () => {
	it('accepts the local loopback client metadata', () => {
		const values = new Map<string, unknown>();
		const client = new OAuthClient({
			clientMetadata: loopbackClientMetadata(),
			responseMode: 'query',
			handleResolver: 'https://public.api.bsky.app',
			stateStore: {
				get: async (key) => values.get(key) as never,
				set: async (key, value) => {
					values.set(key, value);
				},
				del: async (key) => {
					values.delete(key);
				}
			},
			sessionStore: {
				get: async () => undefined,
				set: async () => undefined,
				del: async () => undefined
			},
			runtimeImplementation: {
				createKey: (algorithms) => JoseKey.generate(algorithms),
				getRandomValues: (length) => crypto.getRandomValues(new Uint8Array(length)),
				digest: async (data, algorithm) => {
					const hash = await crypto.subtle.digest(algorithm.name, data as BufferSource);
					return new Uint8Array(hash);
				}
			}
		});
		expect(client).toBeInstanceOf(OAuthClient);
	});
});
