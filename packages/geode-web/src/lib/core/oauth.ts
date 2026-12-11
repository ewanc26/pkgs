/**
 * ATProto OAuth for geode-web. The client lives in @ewanc26/atproto/oauth.
 */

import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

/** Must be part of the scope in croft-click/public/client-metadata.json. */
export const OAUTH_SCOPE = 'atproto repo:blue.moji.collection.item repo:blue.moji.packs.pack repo:blue.moji.packs.packitem blob:image/* repo:click.croft.toolkit.use';

const oauth = createBrowserOAuth(
	{
		scope: OAUTH_SCOPE,
		devRedirectUri: 'http://127.0.0.1:5177/geode/import',
		// One OAuth client for every tool on croft.click: see croft-click/public/client-metadata.json.
		productionMetadataUrl: 'https://croft.click/client-metadata.json',
		productionRedirectUri: 'https://croft.click/geode/import'
	},
	import.meta.env.DEV
);

export const initOAuth = oauth.initOAuth;

export const signInWithOAuth = oauth.signInWithOAuth;
