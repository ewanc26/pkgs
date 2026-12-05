/**
 * Sign-in for the rock-tumbl CLI: browser-based ATProto OAuth (loopback
 * client), with sessions kept at ~/.ewanc26/rock-tumbl/oauth.json and
 * refreshed automatically.
 */

import path from 'node:path'
import { getToolStateDir } from '@ewanc26/croft-click-core/paths'
import {
  createCliOAuth,
  SessionExpiredError,
  type CliOAuthSession,
  type StoredAccount,
} from '@ewanc26/croft-click-core/oauth-node'

// The port and scope are part of the OAuth client id; changing either signs
// every existing session out.
export const OAUTH_SCOPE = 'atproto repo:site.standard.publication repo:site.standard.document blob:*/*'

export const oauth = createCliOAuth({
  clientName: 'rock-tumbl CLI',
  clientUri: 'https://github.com/ewanc26/pkgs/tree/main/packages/rock-tumbl',
  scope: OAUTH_SCOPE,
  port: 8768,
  storePath: () => path.join(getToolStateDir('rock-tumbl'), 'oauth.json'),
})

export function listAccounts(): Promise<StoredAccount[]> {
  return oauth.listAccounts()
}

export function accountName(account: StoredAccount): string {
  return account.handle ?? account.did
}

/**
 * The saved sign-in for `handle` (or the only saved one), otherwise a browser
 * sign-in, unless `interactive` is false.
 */
export async function signIn(handle: string | undefined, interactive: boolean): Promise<CliOAuthSession> {
  let saved
  try {
    saved = await oauth.restore(handle)
  } catch (error) {
    // A revoked or expired sign-in: sign in again when someone is here to.
    if (!(error instanceof SessionExpiredError) || !interactive) throw error
    console.warn(error.message)
    handle = error.handle ?? error.did
  }
  if (saved) return saved
  if (!handle) throw new Error('Not signed in. Run: rock-tumbl --login --handle <your.handle>')
  if (!interactive) {
    throw new Error(`No saved sign-in for ${handle}. Run: rock-tumbl --login --handle ${handle}`)
  }
  console.log(`Opening your browser to sign in as ${handle}…`)
  const session = await oauth.login(handle, {
    onAuthUrl: (url) => console.log(`If your browser doesn't open, visit:\n  ${url}`),
  })
  console.log(`Signed in as ${session.handle ?? session.did}; saved to ${oauth.storePath}`)
  return session
}
