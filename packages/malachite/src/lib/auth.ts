/**
 * CLI sign-in: browser-based ATProto OAuth (loopback client), with sessions
 * kept at ~/.local/state/ewanc26/malachite/oauth.json and refreshed automatically.
 * Signing in, out and choosing an account work as in every croft.click CLI
 * (`@ewanc26/tui/accounts`).
 */

import path from 'node:path';
import type { Client } from '@atproto/lex';
import { resolveIdentity } from '@ewanc26/croft-click-core';
import { createCliOAuth, type StoredAccount } from '@ewanc26/croft-click-core/oauth-node';
import { signIn } from '@ewanc26/tui/accounts';
import { getMalachiteStateDir } from '../utils/platform.js';

export { resolveIdentity };

// The port and scope are part of the OAuth client id; changing either signs
// every existing session out.
export const OAUTH_SCOPE =
  'atproto repo:fm.teal.feed.play repo:fm.teal.alpha.feed.play repo:click.croft.toolkit.use repo:app.rocksky.scrobble';

export const oauth = createCliOAuth({
  clientName: 'Malachite CLI',
  clientUri: 'https://croft.click/malachite',
  scope: OAUTH_SCOPE,
  port: 8765,
  storePath: () => path.join(getMalachiteStateDir(), 'oauth.json'),
});

/**
 * A signed-in client: the saved sign-in for `handle` (or the only one), asking
 * which account when several are saved, otherwise a browser sign-in.
 */
export async function authenticate(handle?: string): Promise<Client> {
  return (await signIn(oauth, 'malachite', handle)).client;
}

export function listAccounts(): Promise<StoredAccount[]> {
  return oauth.listAccounts();
}
