/**
 * Sign-in for the Opal CLI: browser-based ATProto OAuth (loopback client),
 * with sessions kept at ~/.ewanc26/opal/oauth.json and refreshed automatically.
 */

import path from 'node:path';
import type { Client } from '@atproto/lex';
import { getToolStateDir } from '@ewanc26/croft-click-core/paths';
import { createCliOAuth, SessionExpiredError, type StoredAccount } from '@ewanc26/croft-click-core/oauth-node';

// The port and scope are part of the OAuth client id; changing either signs
// every existing session out. Opal only writes posts.
export const OAUTH_SCOPE = 'atproto repo:app.bsky.feed.post';

export const oauth = createCliOAuth({
  clientName: 'Opal CLI',
  clientUri: 'https://opal.croft.click',
  scope: OAUTH_SCOPE,
  port: 8767,
  storePath: () => path.join(getToolStateDir('opal'), 'oauth.json'),
});

export function listAccounts(): Promise<StoredAccount[]> {
  return oauth.listAccounts();
}

export function accountName(account: StoredAccount): string {
  return account.handle ?? account.did;
}

/**
 * Get a signed-in client: the saved sign-in for `handle` (or the only saved
 * one), otherwise a browser sign-in, unless `interactive` is false.
 */
export async function signIn(handle: string | undefined, interactive: boolean): Promise<Client> {
  let saved;
  try {
    saved = await oauth.restore(handle);
  } catch (error) {
    // A revoked or expired sign-in: sign in again when someone is here to.
    if (!(error instanceof SessionExpiredError) || !interactive) throw error;
    console.warn(error.message);
    handle = error.handle ?? error.did;
  }
  if (saved) {
    console.log(`Signed in as ${saved.handle ?? saved.did}`);
    return saved.client;
  }
  if (!handle) throw new Error('Not signed in. Run: opal --login --handle <your.handle>');
  if (!interactive) {
    throw new Error(`No saved sign-in for ${handle}. Run: opal --login --handle ${handle}`);
  }
  console.log(`Opening your browser to sign in as ${handle}…`);
  const session = await oauth.login(handle, {
    onAuthUrl: (url) => console.log(`If your browser doesn't open, visit:\n  ${url}`),
  });
  console.log(`Signed in as ${session.handle ?? session.did}; saved to ${oauth.storePath}`);
  return session.client;
}
