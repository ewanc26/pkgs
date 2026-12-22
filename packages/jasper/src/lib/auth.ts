/**
 * Sign-in for the Jasper CLI: browser-based ATProto OAuth (loopback client),
 * with sessions kept at ~/.local/state/ewanc26/jasper/oauth.json and refreshed automatically.
 * Signing in, out and choosing an account work as in every croft.click CLI
 * (`@ewanc26/tui/accounts`).
 */

import path from "node:path";
import { resolveIdentity } from "@ewanc26/croft-click-core";
import { createCliOAuth } from "@ewanc26/croft-click-core/oauth-node";
import { getJasperDir } from "../utils/logger.js";

export { resolveIdentity };

// The port and scope are part of the OAuth client id; changing either signs
// every existing session out.
export const OAUTH_SCOPE =
  "atproto blob:*/* repo:social.grain.photo repo:social.grain.gallery repo:social.grain.gallery.item repo:so.sprk.feed.post repo:so.sprk.story.post repo:app.bsky.actor.profile repo:app.bsky.feed.post repo:click.croft.toolkit.use";

export const oauth = createCliOAuth({
  clientName: "Jasper CLI",
  clientUri: "https://croft.click/jasper",
  scope: OAUTH_SCOPE,
  port: 8766,
  storePath: () => path.join(getJasperDir(), "oauth.json"),
});
