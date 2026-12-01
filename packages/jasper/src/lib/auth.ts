/**
 * Authentication wrapper for Jasper
 * Supports OAuth (recommended) and app password fallback
 */
import { Client } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import { api } from '@bsky/sdk'
import { prompt, isNonInteractive } from "../utils/input.js";
import * as ui from "../utils/ui.js";
import { log } from "../utils/logger.js";
import {
  listOAuthSessions,
  deleteOAuthSession,
  getOAuthHandle as getStoredOAuthHandle,
} from "../utils/oauth-store.js";
import {
  loginWithOAuth as _loginWithOAuth,
  restoreOAuthSession,
  listOAuthSessionsWithHandles as _listOAuthSessionsWithHandles,
} from "./oauth-login.js";

// Re-export OAuth functions
export {
  loginWithOAuth,
  restoreOAuthSession,
  listOAuthSessionsWithHandles,
} from "./oauth-login.js";

export function getOAuthHandle(did: string): Promise<string | undefined> {
  return getStoredOAuthHandle(did);
}

/** Resolve a handle or DID to its PDS (shared resolver: Slingshot, then direct). */
import { resolveIdentity } from "@ewanc26/croft-click-core";
export { resolveIdentity };

/**
 * Login with app password
 */
export async function loginWithPassword(
  identifier: string,
  password: string,
): Promise<Client> {
  ui.header("Jasper Login");

  ui.startSpinner("Resolving identity...");
  const { did, pds } = await resolveIdentity(identifier);
  ui.succeedSpinner(`Resolved to ${did}`);

  ui.startSpinner("Authenticating...");
  const session = await PasswordSession.login({
    service: pds,
    identifier: did,
    password,
  });
  const client = new Client(session, { service: api.app.service });

  ui.succeedSpinner("Logged in successfully!");
  ui.keyValue("DID", client.assertDid);
  ui.keyValue("Handle", (session as any).handle || "unknown");

  return client;
}

/**
 * Delete an OAuth session
 */
export async function logout(did?: string): Promise<boolean> {
  const sessions = await listOAuthSessions();

  if (sessions.length === 0) {
    log.info("No stored sessions");
    return false;
  }

  const targetDid = did || sessions[0];
  if (!targetDid) {
    return false;
  }

  return deleteOAuthSession(targetDid);
}

/**
 * Authenticate — try OAuth session first, then app password
 */
export async function authenticate(
  handle?: string,
  password?: string,
  useOAuth = true,
): Promise<Client> {
  // Try to restore existing OAuth session
  if (useOAuth) {
    const sessions = await listOAuthSessions();
    if (sessions.length > 0) {
      const did = handle?.startsWith("did:") ? handle : sessions[0]!;
      log.info(`Attempting to restore OAuth session for ${did}...`);
      const client = await restoreOAuthSession(did);
      if (client) {
        log.info("Restored OAuth session successfully.");
        return client;
      }
      log.warn("Could not restore OAuth session.");
    }
  }

  // Fall back to app password
  if (!handle || !password) {
    if (isNonInteractive()) {
      log.error(
        "Authentication requires --handle and --password in non-interactive mode (or a stored OAuth session).",
      );
      process.exit(1);
    }

    log.blank();
    log.info("Please provide your credentials:");
    log.blank();

    if (!handle) {
      handle = await prompt("Handle or DID: ");
    }
    if (!password) {
      password = await prompt("App password: ", true);
    }
  }

  return loginWithPassword(handle!, password!);
}
