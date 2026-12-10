/**
 * ATProto OAuth for geode-web. The client lives in @ewanc26/atproto/oauth.
 */

import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

/** Must match static/client-metadata.json. */
export const OAUTH_SCOPE = 'atproto repo:blue.moji.collection.item repo:blue.moji.packs.pack repo:blue.moji.packs.packitem blob:image/* repo:click.croft.toolkit.use';

const oauth = createBrowserOAuth(
	{
		scope: OAUTH_SCOPE,
		devRedirectUri: 'http://127.0.0.1:5177/import',
		productionMetadataUrl: 'https://geode.croft.click/client-metadata.json'
	},
	import.meta.env.DEV
);

export const initOAuth = oauth.initOAuth;

export const signInWithOAuth = oauth.signInWithOAuth;
