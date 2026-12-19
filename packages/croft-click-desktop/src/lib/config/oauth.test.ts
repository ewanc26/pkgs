import { describe, expect, it } from 'vitest';
import {
	OAUTH_CALLBACK_URL,
	OAUTH_SCOPE,
	TOOL_SCOPES,
	loopbackClientId,
	loopbackClientMetadata,
	scopeCovers
} from './oauth';

describe('OAuth configuration', () => {
	it('asks for every scope each CLI requests, including toolkit use', () => {
		const union = new Set(OAUTH_SCOPE.split(' '));
		expect(union.has('atproto')).toBe(true);
		expect(union.has('repo:click.croft.toolkit.use')).toBe(true);
		for (const scope of Object.values(TOOL_SCOPES)) {
			for (const token of scope.split(' ')) {
				expect(union.has(token), `missing ${token}`).toBe(true);
			}
		}
	});

	it('builds a loopback client ID carrying callback and scope', () => {
		const clientId = loopbackClientId();
		expect(clientId.startsWith('http://localhost?')).toBe(true);
		const params = new URL(clientId).searchParams;
		expect(params.get('redirect_uri')).toBe(OAUTH_CALLBACK_URL);
		expect(params.get('scope')).toBe(OAUTH_SCOPE);
	});

	it('builds native loopback client metadata without hosted documents', () => {
		const metadata = loopbackClientMetadata();
		expect(metadata.application_type).toBe('native');
		expect(metadata.token_endpoint_auth_method).toBe('none');
		expect(metadata.dpop_bound_access_tokens).toBe(true);
		expect(metadata.redirect_uris).toEqual([OAUTH_CALLBACK_URL]);
		expect(metadata.response_types).toEqual(['code']);
		expect(metadata.grant_types).toEqual(['authorization_code', 'refresh_token']);
		expect(metadata.client_id).toBe(loopbackClientId());
		expect(metadata.scope).toBe(OAUTH_SCOPE);
	});

	it('checks granted scopes including wildcard blobs', () => {
		expect(scopeCovers(OAUTH_SCOPE)).toBe(true);
		expect(scopeCovers('atproto repo:click.croft.toolkit.use')).toBe(false);
		expect(scopeCovers('atproto blob:image/* repo:x', 'atproto blob:image/* repo:x')).toBe(true);
		expect(scopeCovers('atproto blob:*/* repo:x', 'atproto blob:image/* repo:x')).toBe(true);
	});
});
