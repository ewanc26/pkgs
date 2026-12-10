/**
 * geode's saved sign-ins: browser-based ATProto OAuth (loopback client), kept
 * in geode's state directory and refreshed automatically. Signing in and
 * choosing an account work as in every CLI (`@ewanc26/tui/accounts`).
 */

import path from 'node:path'
import { getToolStateDir } from '@ewanc26/croft-click-core/paths'
import { createCliOAuth } from '@ewanc26/croft-click-core/oauth-node'

// The port and scope are part of the OAuth client id; changing either signs
// every existing session out.
export const OAUTH_SCOPE =
  'atproto repo:blue.moji.collection.item repo:blue.moji.packs.pack repo:blue.moji.packs.packitem blob:image/* repo:click.croft.toolkit.use'

export const oauth = createCliOAuth({
  clientName: 'geode CLI',
  clientUri: 'https://github.com/ewanc26/pkgs/tree/main/packages/geode',
  scope: OAUTH_SCOPE,
  port: 8769,
  storePath: () => path.join(getToolStateDir('geode'), 'oauth.json'),
})
