/**
 * ATProto OAuth for jasper-web. The client lives in @ewanc26/atproto/oauth.
 */

import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

const oauth = createBrowserOAuth(
  {
    scope: 'atproto blob:*/* repo:social.grain.photo repo:social.grain.gallery repo:social.grain.gallery.item repo:so.sprk.feed.post repo:so.sprk.story.post repo:app.bsky.actor.profile repo:click.croft.toolkit.use',
    devRedirectUri: 'http://127.0.0.1:5174/import',
    productionMetadataUrl: 'https://jasper.croft.click/client-metadata.json',
  },
  import.meta.env.DEV,
);

export const initOAuth = oauth.initOAuth;

export const signInWithOAuth = oauth.signInWithOAuth;
