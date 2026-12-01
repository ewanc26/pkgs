/**
 * ATProto OAuth for opal-web. The client lives in @ewanc26/atproto/oauth.
 */

import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

const oauth = createBrowserOAuth(
  {
    scope: 'atproto repo:app.bsky.feed.post repo:click.croft.toolkit.use',
    devRedirectUri: 'http://127.0.0.1:5174/import',
    productionMetadataUrl: 'https://opal.croft.click/client-metadata.json',
  },
  import.meta.env.DEV,
);

export const initOAuth = oauth.initOAuth;

export const signInWithOAuth = oauth.signInWithOAuth;
