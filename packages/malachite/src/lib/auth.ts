/**
 * CLI sign-in: browser-based ATProto OAuth (loopback client), with sessions
 * kept at ~/.ewanc26/malachite/oauth.json and refreshed automatically.
 */

import path from 'node:path';
import type { Client } from '@atproto/lex';
import { resolveIdentity } from '@ewanc26/croft-click-core';
import { createCliOAuth, SessionExpiredError, type StoredAccount } from '@ewanc26/croft-click-core/oauth-node';
import { prompt, isNonInteractive } from '../utils/input.js';
import * as ui from '../utils/ui.js';
import { log } from '../utils/logger.js';
import { getMalachiteStateDir } from '../utils/platform.js';

export { resolveIdentity };

// The port and scope are part of the OAuth client id; changing either signs
// every existing session out.
export const OAUTH_SCOPE =
  'atproto repo:fm.teal.feed.play repo:fm.teal.alpha.feed.play repo:click.croft.toolkit.use repo:app.rocksky.scrobble';

export const oauth = createCliOAuth({
  clientName: 'Malachite CLI',
  clientUri: 'https://malachite.croft.click',
  scope: OAUTH_SCOPE,
  port: 8765,
  storePath: () => path.join(getMalachiteStateDir(), 'oauth.json'),
});

/** Sign in through the browser and store the session. */
export async function loginWithOAuth(handle?: string): Promise<Client> {
  ui.header('ATProto Sign-in');

  if (!handle) {
    if (isNonInteractive()) {
      throw new Error('Signing in needs a handle in non-interactive mode. Pass -h/--handle with --oauth-login.');
    }
    handle = await prompt('Handle or DID: ');
  } else {
    ui.keyValue('Handle or DID', handle);
  }
  if (!handle) throw new Error('A handle or DID is required.');
  console.log('');

  ui.startSpinner('Opening your browser to sign in…');
  try {
    const session = await oauth.login(handle, {
      onAuthUrl: (url) => {
        ui.stopSpinner();
        ui.info(`If your browser doesn't open, visit:\n  ${url}`);
        ui.startSpinner('Waiting for you to approve the sign-in in your browser…');
      },
    });
    ui.succeedSpinner(`Signed in as ${session.handle ?? session.did}`);
    ui.info(`Session saved to ${oauth.storePath}; it refreshes automatically.`);
    console.log('');
    return session.client;
  } catch (error) {
    ui.failSpinner('Sign-in failed');
    throw error;
  }
}

/**
 * Get a signed-in client: the stored session for `handle` (or the only stored
 * one), otherwise a browser sign-in when running interactively.
 */
export async function authenticate(handle?: string): Promise<Client> {
  let session;
  try {
    session = await oauth.restore(handle);
  } catch (error) {
    // A revoked or expired sign-in: sign in again when someone is here to.
    if (!(error instanceof SessionExpiredError) || isNonInteractive()) throw error;
    log.warn(error.message);
    return loginWithOAuth(error.handle ?? error.did);
  }
  if (session) {
    log.info(`Signed in as ${session.handle ?? session.did}`);
    return session.client;
  }
  if (isNonInteractive()) {
    throw new Error(
      handle
        ? `No saved sign-in for ${handle}. Run malachite --oauth-login -h ${handle} first.`
        : 'Not signed in. Run malachite --oauth-login first.',
    );
  }
  return loginWithOAuth(handle);
}

export function listAccounts(): Promise<StoredAccount[]> {
  return oauth.listAccounts();
}

/** Forget a stored session. Returns the DID removed, or null if none matched. */
export function logout(handle?: string): Promise<string | null> {
  return oauth.logout(handle);
}
