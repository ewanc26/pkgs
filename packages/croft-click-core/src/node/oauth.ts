/**
 * Browser-based OAuth sign-in for command-line tools, after Sequoia's CLI.
 *
 * Uses an AT Protocol loopback client (`client_id` = `http://localhost?…`), so
 * there is no hosted client metadata. Sign-in starts a one-shot HTTP server on
 * 127.0.0.1, opens the PDS's authorisation page in the user's browser, and
 * exchanges the code it redirects back with. Sessions persist in one JSON file
 * (mode 0600), keyed by DID, and refresh themselves on later runs.
 *
 * Import from `@ewanc26/croft-click-core/oauth-node`; it needs Node and the
 * `@atproto/oauth-client-node` and `open` packages.
 *
 * The loopback `client_id` embeds the redirect URI and scope, and sessions are
 * bound to it: changing a tool's port or scope signs every user of it out.
 */

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { Client } from '@atproto/lex';
import {
  NodeOAuthClient,
  TokenInvalidError,
  TokenRefreshError,
  TokenRevokedError,
  type OAuthSession,
  type NodeSavedSession,
  type NodeSavedSessionStore,
  type NodeSavedState,
  type NodeSavedStateStore,
} from '@atproto/oauth-client-node';
import { identityEndpoints, resolveIdentity } from '../auth.js';

export interface CliOAuthConfig {
  /** Shown on the PDS's authorisation page, e.g. "Malachite CLI". */
  clientName: string;
  /** The tool's home page. */
  clientUri: string;
  /** Space-separated OAuth scope. Part of the client id: see the module note. */
  scope: string;
  /** Loopback port for the callback. Part of the client id: see the module note. */
  port: number;
  /** JSON file sessions are kept in, or a function giving it, called on first use. */
  storePath: string | (() => string);
}

export interface CliOAuthLoginOptions {
  /** Told the authorisation URL, so it can be shown in case no browser opens. */
  onAuthUrl?: (url: string) => void;
  /** Open the URL in the default browser. Defaults to true. */
  openBrowser?: boolean;
  /** How long to wait for the browser to come back. Defaults to five minutes. */
  timeoutMs?: number;
}

export interface CliOAuthSession {
  client: Client;
  /** The underlying session, for code that needs its `fetchHandler` directly. */
  session: OAuthSession;
  did: string;
  /** The handle the account had when it signed in, if known. */
  handle?: string;
}

export interface StoredAccount {
  did: string;
  handle?: string;
}

export interface CliOAuth {
  readonly storePath: string;
  readonly callbackUrl: string;
  /** The loopback client id this tool signs in as. */
  readonly clientId: string;
  /** Sign in through the browser and store the session. */
  login(identifier: string, options?: CliOAuthLoginOptions): Promise<CliOAuthSession>;
  /**
   * Resume a stored session. `identifier` is a DID or a handle; without one,
   * the only stored account is used. Returns null when nothing matches.
   * Throws when several accounts are stored and none was named, and
   * {@link SessionExpiredError} when the session can no longer be refreshed.
   */
  restore(identifier?: string): Promise<CliOAuthSession | null>;
  /** Every stored account. */
  listAccounts(): Promise<StoredAccount[]>;
  /** Forget a stored session (the only one, without an identifier). Returns the DID removed. */
  logout(identifier?: string): Promise<string | null>;
}

/** A saved sign-in was revoked or expired; signing in again fixes it. */
export class SessionExpiredError extends Error {
  constructor(
    readonly did: string,
    readonly handle: string | undefined,
    cause: unknown,
  ) {
    super(`The saved sign-in for ${handle ?? did} has expired or was revoked. Sign in again.`, { cause });
    this.name = 'SessionExpiredError';
  }
}

// ─── Session file ─────────────────────────────────────────────────────────────

interface OAuthFile {
  states: Record<string, NodeSavedState>;
  sessions: Record<string, NodeSavedSession>;
  /** DID → handle, for display and for choosing an account by handle. */
  handles: Record<string, string>;
}

/** Read and write the session file. Exported for tests. */
export function oauthFileStore(fileOrGetter: string | (() => string)) {
  let resolved: string | undefined;
  const filePath = () => (resolved ??= typeof fileOrGetter === 'string' ? fileOrGetter : fileOrGetter());

  // Every change is a read-modify-write of the whole file; serialise them so
  // concurrent writes from one process can't drop each other's changes.
  let queue: Promise<unknown> = Promise.resolve();

  async function load(): Promise<OAuthFile> {
    try {
      const parsed = JSON.parse(await fs.readFile(filePath(), 'utf-8')) as Partial<OAuthFile>;
      return { states: parsed.states ?? {}, sessions: parsed.sessions ?? {}, handles: parsed.handles ?? {} };
    } catch {
      return { states: {}, sessions: {}, handles: {} };
    }
  }

  async function save(data: OAuthFile): Promise<void> {
    const file = filePath();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    // writeFile's mode only applies when it creates the file.
    if (process.platform !== 'win32') await fs.chmod(file, 0o600);
  }

  function update<T>(change: (data: OAuthFile) => T): Promise<T> {
    const next = queue.then(async () => {
      const data = await load();
      const result = change(data);
      await save(data);
      return result;
    });
    queue = next.catch(() => undefined);
    return next;
  }

  const stateStore: NodeSavedStateStore = {
    set: async (key, state) => void (await update((d) => { d.states[key] = state; })),
    get: async (key) => (await load()).states[key],
    del: async (key) => void (await update((d) => { delete d.states[key]; })),
  };

  const sessionStore: NodeSavedSessionStore = {
    set: async (sub, session) => void (await update((d) => { d.sessions[sub] = session; })),
    get: async (sub) => (await load()).sessions[sub],
    del: async (sub) => void (await update((d) => { delete d.sessions[sub]; })),
  };

  return {
    filePath,
    load,
    update,
    stateStore,
    sessionStore,
    setHandle: (did: string, handle: string) => update((d) => { d.handles[did] = handle; }),
  };
}

/**
 * Pick the stored DID an identifier names: a DID, or a handle in the store's
 * handle map. Without an identifier, the only stored account. Exported for tests.
 */
export function pickAccount(data: Pick<OAuthFile, 'sessions' | 'handles'>, identifier?: string): string | null {
  const dids = Object.keys(data.sessions);
  if (!identifier) {
    if (dids.length <= 1) return dids[0] ?? null;
    const names = dids.map((did) => data.handles[did] ?? did).join(', ');
    throw new Error(`Several accounts are signed in (${names}). Choose one with --handle.`);
  }
  const wanted = identifier.trim().replace(/^@/, '').toLowerCase();
  if (wanted.startsWith('did:')) return dids.find((did) => did.toLowerCase() === wanted) ?? null;
  return dids.find((did) => data.handles[did]?.toLowerCase() === wanted) ?? null;
}

/**
 * Like {@link pickAccount}, but when a handle isn't in the handle map (a
 * session signed in by DID, or a handle that has changed), resolve it and
 * match on the DID. Exported for tests.
 */
export async function findAccount(
  data: Pick<OAuthFile, 'sessions' | 'handles'>,
  identifier: string | undefined,
  resolveDid: (handle: string) => Promise<string>,
): Promise<{ did: string; resolvedHandle?: string } | null> {
  const did = pickAccount(data, identifier);
  if (did || !identifier) return did ? { did } : null;
  const handle = identifier.trim().replace(/^@/, '');
  if (handle.startsWith('did:') || Object.keys(data.sessions).length === 0) return null;
  let resolved: string;
  try {
    resolved = await resolveDid(handle);
  } catch {
    return null;
  }
  return data.sessions[resolved] ? { did: resolved, resolvedHandle: handle } : null;
}

// ─── Callback server ──────────────────────────────────────────────────────────

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function resultPage(title: string, ok: boolean, detail: string): string {
  return `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
  <body style="font-family:monospace;background:#1e1e2e;color:#cdd6f4;padding:3rem;text-align:center">
    <h1 style="font-weight:400">${ok ? 'Signed in' : 'Sign-in failed'}</h1>
    <p>${escapeHtml(detail)}</p>
  </body>
</html>`;
}

interface CallbackServer {
  /** Resolves with the callback's query parameters. */
  params: Promise<URLSearchParams>;
  close(): void;
}

/** Listen on 127.0.0.1 for one OAuth redirect. Resolves once listening. Exported for tests. */
export function listenForCallback(
  port: number,
  options: { title: string; timeoutMs: number; pathname?: string },
): Promise<CallbackServer> {
  const pathname = options.pathname ?? '/oauth/callback';
  return new Promise((resolveListening, rejectListening) => {
    let settle!: { resolve: (p: URLSearchParams) => void; reject: (e: Error) => void };
    const params = new Promise<URLSearchParams>((resolve, reject) => {
      settle = { resolve, reject };
    });
    // Rejections are delivered through `params`; don't let one go unhandled
    // if the caller stops listening first.
    params.catch(() => undefined);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
      if (url.pathname !== pathname) {
        res.writeHead(404).end('Not found');
        return;
      }
      const error = url.searchParams.get('error');
      const detail = error
        ? url.searchParams.get('error_description') ?? error
        : 'You can close this tab and return to the terminal.';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(resultPage(options.title, !error, detail));
      close();
      if (error) settle.reject(new Error(`Sign-in was not completed: ${detail}`));
      else settle.resolve(url.searchParams);
    });

    function close() {
      if (timer) clearTimeout(timer);
      server.close();
      server.closeAllConnections?.();
    }

    server.once('error', (err: NodeJS.ErrnoException) => {
      if (timer) clearTimeout(timer);
      rejectListening(
        err.code === 'EADDRINUSE'
          ? new Error(`Port ${port} is already in use, so the sign-in callback can't be received. Close whatever is using it and try again.`)
          : err,
      );
    });

    server.listen(port, '127.0.0.1', () => {
      timer = setTimeout(() => {
        close();
        settle.reject(new Error('Timed out waiting for the browser sign-in. Please try again.'));
      }, options.timeoutMs);
      resolveListening({ params, close });
    });
  });
}

// ─── Client ───────────────────────────────────────────────────────────────────

/** In-process lock, so token refreshes within one run don't race. */
function createRequestLock() {
  const locks = new Map<string, Promise<void>>();
  return async function requestLock<T>(key: string, fn: () => T | PromiseLike<T>): Promise<T> {
    while (locks.has(key)) await locks.get(key);
    let release!: () => void;
    locks.set(key, new Promise<void>((r) => { release = r; }));
    try {
      return await fn();
    } finally {
      locks.delete(key);
      release();
    }
  };
}

/** The loopback client id for a callback URL and scope. */
export function loopbackClientId(callbackUrl: string, scope: string): string {
  return `http://localhost?${new URLSearchParams([
    ['redirect_uri', callbackUrl],
    ['scope', scope],
  ])}`;
}

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

export function createCliOAuth(config: CliOAuthConfig): CliOAuth {
  const callbackUrl = `http://127.0.0.1:${config.port}/oauth/callback`;
  const clientId = loopbackClientId(callbackUrl, config.scope);
  const store = oauthFileStore(config.storePath);

  let oauthClient: NodeOAuthClient | null = null;
  const getClient = () =>
    (oauthClient ??= new NodeOAuthClient({
      clientMetadata: {
        client_id: clientId,
        client_name: config.clientName,
        client_uri: config.clientUri,
        redirect_uris: [callbackUrl],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        application_type: 'web',
        scope: config.scope,
        dpop_bound_access_tokens: true,
      },
      stateStore: store.stateStore,
      sessionStore: store.sessionStore,
      // plc.directory, unless ATPROTO_PLC_URL points at another network.
      plcDirectoryUrl: identityEndpoints().plcUrl,
      requestLock: createRequestLock(),
    }));

  const resolveDid = async (handle: string) => (await resolveIdentity(handle)).did;

  /** The stored DID an identifier names, remembering a newly resolved handle. */
  async function accountFor(identifier?: string): Promise<{ did: string; data: OAuthFile } | null> {
    const data = await store.load();
    const found = await findAccount(data, identifier, resolveDid);
    if (!found) return null;
    if (found.resolvedHandle) {
      await store.setHandle(found.did, found.resolvedHandle);
      data.handles[found.did] = found.resolvedHandle;
    }
    return { did: found.did, data };
  }

  return {
    get storePath() {
      return store.filePath();
    },
    callbackUrl,
    clientId,

    async login(identifier, options = {}) {
      const input = identifier.trim().replace(/^@/, '');
      if (!input) throw new Error('A handle or DID is needed to sign in.');
      const identity = await resolveIdentity(input);

      // Listen before sending the user anywhere, so a busy port fails early.
      const callback = await listenForCallback(config.port, {
        title: config.clientName,
        timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      });
      try {
        const client = getClient();
        const url = (await client.authorize(identity.did, { scope: config.scope })).toString();
        options.onAuthUrl?.(url);
        if (options.openBrowser !== false) {
          try {
            const { default: open } = await import('open');
            await open(url);
          } catch {
            // No browser available: the URL was handed to onAuthUrl to show.
          }
        }

        const { session } = await client.callback(await callback.params);
        const handle = identity.handle !== identity.did ? identity.handle : undefined;
        if (handle) await store.setHandle(session.did, handle);
        return { client: new Client(session), session, did: session.did, handle };
      } finally {
        callback.close();
      }
    },

    async restore(identifier) {
      const account = await accountFor(identifier);
      if (!account) return null;
      const { did, data } = account;
      try {
        const session = await getClient().restore(did);
        return { client: new Client(session), session, did, handle: data.handles[did] };
      } catch (error) {
        if (
          error instanceof TokenRefreshError ||
          error instanceof TokenRevokedError ||
          error instanceof TokenInvalidError
        ) {
          throw new SessionExpiredError(did, data.handles[did], error);
        }
        throw error;
      }
    },

    async listAccounts() {
      const data = await store.load();
      return Object.keys(data.sessions).map((did) => ({ did, handle: data.handles[did] }));
    },

    async logout(identifier) {
      const account = await accountFor(identifier);
      if (!account) return null;
      const { did } = account;
      // Revoke the tokens at the authorisation server too, where it can be reached.
      try {
        await getClient().revoke(did);
      } catch {
        // Unreachable or already invalid: forgetting it locally is enough.
      }
      await store.update((d) => {
        delete d.sessions[did];
        delete d.handles[did];
      });
      return did;
    },
  };
}
