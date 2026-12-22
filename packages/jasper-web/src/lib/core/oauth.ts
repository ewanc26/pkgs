/**
 * ATProto OAuth for jasper-web. The client lives in @ewanc26/atproto/oauth.
 */

import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

const oauth = createBrowserOAuth(
  {
    scope: 'atproto blob:*/* repo:social.grain.photo repo:social.grain.gallery repo:social.grain.gallery.item repo:so.sprk.feed.post repo:so.sprk.story.post repo:app.bsky.actor.profile repo:app.bsky.feed.post repo:click.croft.toolkit.use',
    devRedirectUri: 'http://127.0.0.1:5174/jasper/import',
    // One OAuth client for every tool on croft.click: see croft-click/public/client-metadata.json.
    productionMetadataUrl: 'https://croft.click/client-metadata.json',
    productionRedirectUri: 'https://croft.click/jasper/import',
  },
  import.meta.env.DEV,
);

export const initOAuth = oauth.initOAuth;

export const signInWithOAuth = oauth.signInWithOAuth;
