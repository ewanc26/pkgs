/**
 * ATProto OAuth client for browser apps. Wraps @atproto/oauth-client-browser.
 *
 * Import from `@ewanc26/atproto/oauth`, not the package root, so server builds
 * never load the browser client.
 */

import { BrowserOAuthClient } from '@atproto/oauth-client-browser';
import { Client } from '@atproto/lex';

export interface BrowserOAuthConfig {
  /** Space-separated OAuth scope for the app. */
  scope: string;
  /**
   * Loopback redirect for development, e.g. `http://127.0.0.1:5173/import`.
   * It must use 127.0.0.1: RFC 8252 disallows `localhost` in loopback redirects.
   */
  devRedirectUri: string;
  /** Hosted client-metadata document used in production, e.g. `https://app.example/client-metadata.json`. */
  productionMetadataUrl: string;
  /** Handle resolver used by the OAuth client. Defaults to Bluesky's. */
  handleResolver?: string;
}

export interface BrowserOAuth {
  /** Call once on mount. Returns a Client if a session is active, else null. */
  initOAuth(): Promise<Client | null>;
  /** Start sign-in for a handle. Redirects the browser; never resolves normally. */
  signInWithOAuth(handle: string): Promise<never>;
}

/**
 * Build the OAuth functions for one app.
 *
 * @param config  The app's scope, redirect and metadata.
 * @param isDev   Whether the app is running in development (use the loopback client).
 */
export function createBrowserOAuth(config: BrowserOAuthConfig, isDev: boolean): BrowserOAuth {
  const clientId = isDev
    ? `http://localhost?${new URLSearchParams([
        ['redirect_uri', config.devRedirectUri],
        ['scope', config.scope],
      ])}`
    : config.productionMetadataUrl;

  // Singleton: BrowserOAuthClient.load() is async and should run once.
  let client: Promise<BrowserOAuthClient> | null = null;
  const getClient = () => {
    if (!client) {
      // load() picks the loopback metadata for http:// client ids and fetches the document for https://.
      client = BrowserOAuthClient.load({
        clientId,
        handleResolver: config.handleResolver ?? 'https://bsky.social',
      });
    }
    return client;
  };

  return {
    async initOAuth() {
      const oauth = await getClient();
      const result = await oauth.init();
      if (!result) return null;
      return new Client(result.session);
    },
    async signInWithOAuth(handle) {
      const oauth = await getClient();
      await oauth.signIn(handle, { scope: config.scope });
      throw new Error('redirect should have occurred');
    },
  };
}
