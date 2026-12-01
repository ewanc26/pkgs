/**
 * ATProto OAuth for bismuth-web. The client lives in @ewanc26/atproto/oauth.
 */

import type { Agent } from '@atproto/api';
import { createBrowserOAuth } from '@ewanc26/atproto/oauth';

const oauth = createBrowserOAuth(
  {
    scope: 'atproto repo:click.croft.toolkit.use',
    devRedirectUri: 'http://127.0.0.1:5176/convert',
    productionMetadataUrl: 'https://bismuth.croft.click/client-metadata.json',
  },
  import.meta.env.DEV,
);

export async function initOAuth(): Promise<Agent | null> {
  const session = await oauth.initOAuth();
  return session as unknown as Agent | null;
}

export const signInWithOAuth = oauth.signInWithOAuth;
