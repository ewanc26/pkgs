import type { OAuthClientMetadataInput } from '@atproto/oauth-client';

/**
 * Loopback port for the desktop OAuth callback.
 *
 * The CLIs pick 8765 (malachite), 8766 (jasper), 8767 (opal), 8768
 * (rock-tumbl) and 8769 (geode), so the desktop app uses 8770 to avoid
 * colliding with a CLI running at the same time.
 */
export const OAUTH_PORT = 8770;
export const OAUTH_CALLBACK_URL = `http://127.0.0.1:${OAUTH_PORT}/oauth/callback`;
export const OAUTH_CLIENT_NAME = 'croft.click desktop';
export const OAUTH_CLIENT_URI = 'https://croft.click';

/** Scopes requested by each croft.click CLI (plus toolkit usage). */
export const TOOL_SCOPES = {
	malachite:
		'atproto repo:fm.teal.feed.play repo:fm.teal.alpha.feed.play repo:click.croft.toolkit.use repo:app.rocksky.scrobble',
	opal: 'atproto repo:app.bsky.feed.post repo:click.croft.toolkit.use',
	jasper:
		'atproto blob:*/* repo:social.grain.photo repo:social.grain.gallery repo:social.grain.gallery.item repo:so.sprk.feed.post repo:so.sprk.story.post repo:app.bsky.actor.profile repo:app.bsky.feed.post repo:click.croft.toolkit.use',
	geode:
		'atproto repo:blue.moji.collection.item repo:blue.moji.packs.pack repo:blue.moji.packs.packitem blob:image/* repo:click.croft.toolkit.use',
	rockTumbl:
		'atproto repo:site.standard.publication repo:site.standard.document repo:click.croft.toolkit.use blob:*/*',
	tourmaline: 'atproto repo:app.bsky.feed.post blob:image/png repo:click.croft.toolkit.use',
	bismuth: 'atproto repo:click.croft.toolkit.use'
} as const;

/**
 * One sign-in is shared across every tool, so the client metadata asks for
 * the union of every tool's scopes up front.
 */
export const OAUTH_SCOPE = Array.from(
	new Set(Object.values(TOOL_SCOPES).flatMap((scope) => scope.split(/\s+/).filter(Boolean)))
).join(' ');

/**
 * The loopback client ID is a URL carrying the callback and scope. The
 * desktop app talks straight to each user's PDS and does not use the
 * oauth.croft.click node, so no hosted client metadata document is needed.
 */
export function loopbackClientId(callbackUrl = OAUTH_CALLBACK_URL, scope = OAUTH_SCOPE): string {
	const params = new URLSearchParams([
		['redirect_uri', callbackUrl],
		['scope', scope]
	]);
	return `http://localhost?${params.toString()}`;
}

export function loopbackClientMetadata(): OAuthClientMetadataInput {
	return {
		client_id: loopbackClientId(),
		client_name: OAUTH_CLIENT_NAME,
		client_uri: OAUTH_CLIENT_URI,
		redirect_uris: [OAUTH_CALLBACK_URL],
		grant_types: ['authorization_code', 'refresh_token'],
		response_types: ['code'],
		token_endpoint_auth_method: 'none',
		application_type: 'native',
		scope: OAUTH_SCOPE,
		dpop_bound_access_tokens: true
	};
}

/**
 * Check that a granted scope list covers everything the desktop app asked
 * for. A wildcard blob scope (blob, star, slash, star) covers narrower
 * image-only blob grants, matching how the PDS compares them.
 */
export function scopeCovers(granted: string, required: string = OAUTH_SCOPE): boolean {
	const have = new Set(granted.split(/\s+/).filter(Boolean));
	return required
		.split(/\s+/)
		.filter(Boolean)
		.every((token) => have.has(token) || (token.startsWith('blob:') && have.has('blob:*/*')));
}
