/**
 * rock-tumbl's saved sign-ins: browser-based ATProto OAuth (loopback client),
 * kept at ~/.local/state/ewanc26/rock-tumbl/oauth.json and refreshed automatically.
 * Signing in and choosing an account work as in every CLI
 * (`@ewanc26/tui/accounts`).
 */

import path from 'node:path'
import { getToolStateDir } from '@ewanc26/croft-click-core/paths'
import { createCliOAuth } from '@ewanc26/croft-click-core/oauth-node'

// The port and scope are part of the OAuth client id; changing either signs
// every existing session out.
export const OAUTH_SCOPE =
  'atproto repo:site.standard.publication repo:site.standard.document repo:click.croft.toolkit.use blob:*/*'

export const oauth = createCliOAuth({
  clientName: 'rock-tumbl CLI',
  clientUri: 'https://github.com/ewanc26/pkgs/tree/main/packages/rock-tumbl',
  scope: OAUTH_SCOPE,
  port: 8768,
  storePath: () => path.join(getToolStateDir('rock-tumbl'), 'oauth.json'),
})
