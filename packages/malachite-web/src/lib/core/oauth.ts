/**
 * ATProto OAuth for malachite-web. The client lives in @ewanc26/atproto/oauth.
 */

import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

const oauth = createBrowserOAuth(
  {
    scope: 'atproto repo:fm.teal.feed.play repo:fm.teal.alpha.feed.play repo:click.croft.toolkit.use repo:app.rocksky.scrobble',
    devRedirectUri: 'http://127.0.0.1:5173/malachite/import',
    // One OAuth client for every tool on croft.click: see croft-click/public/client-metadata.json.
    productionMetadataUrl: 'https://croft.click/client-metadata.json',
    productionRedirectUri: 'https://croft.click/malachite/import',
  },
  import.meta.env.DEV,
);

export const initOAuth = oauth.initOAuth;

export const signInWithOAuth = oauth.signInWithOAuth;
