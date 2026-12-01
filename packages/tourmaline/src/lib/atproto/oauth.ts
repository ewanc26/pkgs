/**
 * ATProto OAuth for tourmaline. The client lives in @ewanc26/atproto/oauth.
 */

import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

const oauth = createBrowserOAuth(
  {
    scope: 'atproto repo:app.bsky.feed.post blob:image/png repo:click.croft.toolkit.use',
    devRedirectUri: 'http://127.0.0.1:5173/share',
    productionMetadataUrl: 'https://tourmaline.croft.click/oauth-client-metadata.json',
  },
  import.meta.env.DEV,
);

export const initOAuth = oauth.initOAuth;

export const signInWithOAuth = oauth.signInWithOAuth;
