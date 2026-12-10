/**
 * ATProto OAuth for rock-tumbl-web. The client lives in @ewanc26/atproto/oauth.
 */

import type { Agent } from '@atproto/api';
import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

const oauth = createBrowserOAuth(
  {
    scope: 'atproto repo:click.croft.toolkit.use',
    devRedirectUri: 'http://127.0.0.1:5173/rock-tumbl/convert',
    // One OAuth client for every tool on croft.click: see croft-click/public/client-metadata.json.
    productionMetadataUrl: 'https://croft.click/client-metadata.json',
    productionRedirectUri: 'https://croft.click/rock-tumbl/convert',
  },
  import.meta.env.DEV,
);

export async function initOAuth(): Promise<Agent | null> {
  const session = await oauth.initOAuth();
  return session as unknown as Agent | null;
}

export const signInWithOAuth = oauth.signInWithOAuth;
