/**
 * Opal's saved sign-ins: browser-based ATProto OAuth (loopback client), kept
 * at ~/.local/state/ewanc26/opal/oauth.json and refreshed automatically. Signing in and
 * choosing an account work as in every CLI (`@ewanc26/tui/accounts`).
 */

import path from 'node:path';
import { getToolStateDir } from '@ewanc26/croft-click-core/paths';
import { createCliOAuth } from '@ewanc26/croft-click-core/oauth-node';

// The port and scope are part of the OAuth client id; changing either signs
// every existing session out. Opal writes posts, and one usage record per import.
export const OAUTH_SCOPE = 'atproto repo:app.bsky.feed.post repo:click.croft.toolkit.use';

export const oauth = createCliOAuth({
  clientName: 'Opal CLI',
  clientUri: 'https://croft.click/opal',
  scope: OAUTH_SCOPE,
  port: 8767,
  storePath: () => path.join(getToolStateDir('opal'), 'oauth.json'),
});
