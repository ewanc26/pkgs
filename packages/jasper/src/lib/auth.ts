/**
 * Sign-in for the Jasper CLI: browser-based ATProto OAuth (loopback client),
 * with sessions kept at ~/.ewanc26/jasper/oauth.json and refreshed automatically.
 */

import path from "node:path";
import type { Client } from "@atproto/lex";
import { resolveIdentity } from "@ewanc26/croft-click-core";
import { createCliOAuth, SessionExpiredError, type StoredAccount } from "@ewanc26/croft-click-core/oauth-node";
import { prompt, isNonInteractive } from "../utils/input.js";
import * as ui from "../utils/ui.js";
import { log, getJasperDir } from "../utils/logger.js";

export { resolveIdentity };

// The port and scope are part of the OAuth client id; changing either signs
// every existing session out.
export const OAUTH_SCOPE =
  "atproto blob:*/* repo:social.grain.photo repo:social.grain.gallery repo:social.grain.gallery.item repo:so.sprk.feed.post repo:so.sprk.story.post repo:app.bsky.actor.profile repo:click.croft.toolkit.use";

export const oauth = createCliOAuth({
  clientName: "Jasper CLI",
  clientUri: "https://jasper.croft.click",
  scope: OAUTH_SCOPE,
  port: 8766,
  storePath: () => path.join(getJasperDir(), "oauth.json"),
});

/** Sign in through the browser and store the session. */
export async function loginWithOAuth(handle?: string): Promise<Client> {
  ui.header("Jasper Sign-in");

  if (!handle) {
    if (isNonInteractive()) {
      throw new Error("Signing in needs a handle in non-interactive mode. Pass --handle with --oauth-login.");
    }
    handle = await prompt("Handle or DID: ");
  } else {
    ui.keyValue("Handle or DID", handle);
  }
  if (!handle) throw new Error("A handle or DID is required.");
  console.log("");

  ui.startSpinner("Opening your browser to sign in…");
  try {
    const session = await oauth.login(handle, {
      onAuthUrl: (url) => {
        ui.stopSpinner();
        ui.info(`If your browser doesn't open, visit:\n  ${url}`);
        ui.startSpinner("Waiting for you to approve the sign-in in your browser…");
      },
    });
    ui.succeedSpinner(`Signed in as ${session.handle ?? session.did}`);
    ui.info(`Session saved to ${oauth.storePath}; it refreshes automatically.`);
    console.log("");
    return session.client;
  } catch (error) {
    ui.failSpinner("Sign-in failed");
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
        ? `No saved sign-in for ${handle}. Run jasper --oauth-login --handle ${handle} first.`
        : "Not signed in. Run jasper --oauth-login first.",
    );
  }
  return loginWithOAuth(handle);
}

export function listOAuthSessionsWithHandles(): Promise<StoredAccount[]> {
  return oauth.listAccounts();
}

/** Forget a stored session. Returns whether one was removed. */
export async function logout(handle?: string): Promise<boolean> {
  return (await oauth.logout(handle)) !== null;
}
