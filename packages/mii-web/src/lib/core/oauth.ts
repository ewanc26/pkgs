/**
 * ATProto OAuth for mii-web. The client lives in @ewanc26/atproto/oauth.
 */

import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

/** Must be part of the scope in croft-click/static/client-metadata.json. */
export const OAUTH_SCOPE =
	'atproto repo:click.croft.mii.character repo:click.croft.mii.current blob:image/png';

const oauth = createBrowserOAuth(
	{
		scope: OAUTH_SCOPE,
		devRedirectUri: 'http://127.0.0.1:5178/mii/editor',
		// One OAuth client for every tool on croft.click: see croft-click/static/client-metadata.json.
		productionMetadataUrl: 'https://croft.click/client-metadata.json',
		productionRedirectUri: 'https://croft.click/mii/editor'
	},
	import.meta.env.DEV
);

export const initOAuth = oauth.initOAuth;

export const signInWithOAuth = oauth.signInWithOAuth;
