/**
 * ATProto authentication — environment-agnostic.
 * No CLI prompts; credentials come from the caller.
 */

import { Client } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import { api } from '@bsky/sdk'
import { SLINGSHOT_RESOLVER } from './config.js'

export interface ResolvedIdentity {
  did: string;
  handle: string;
  pds: string;
}

export interface ResolveOptions {
  /**
   * Slingshot base URL. Set to `null` to skip Slingshot and resolve directly.
   * Defaults to Slingshot on the public network, and to none when the PLC
   * directory or handle resolver points elsewhere.
   */
  resolverBase?: string | null;
  /** Fetch implementation (defaults to the global `fetch`). */
  fetch?: typeof fetch;
  /** Per-attempt timeout for the Slingshot request, in milliseconds. */
  timeoutMs?: number;
  /** PLC directory for did:plc documents (defaults to {@link identityEndpoints}). */
  plcUrl?: string;
  /** Service answering `com.atproto.identity.resolveHandle` (defaults to {@link identityEndpoints}). */
  handleResolver?: string;
}

const DEFAULT_TIMEOUT_MS = 10_000;

/** The public PLC directory. */
export const PUBLIC_PLC_DIRECTORY = 'https://plc.directory';
/** The public Bluesky AppView, which resolves handles on the public network. */
export const PUBLIC_HANDLE_RESOLVER = 'https://public.api.bsky.app';

export interface IdentityEndpoints {
  /** PLC directory that serves did:plc documents. */
  plcUrl: string;
  /** Service answering `com.atproto.identity.resolveHandle`. */
  handleResolver: string;
  /**
   * Whether either points away from the public network. Slingshot only knows
   * the public network, so it is skipped then.
   */
  custom: boolean;
}

/** `process.env` where there is one; browsers have none. */
function processEnv(): Record<string, string | undefined> {
  return typeof process !== 'undefined' && process.env ? process.env : {};
}

function endpointUrl(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an http(s) URL, got "${value}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${name} must be an http(s) URL, got "${value}"`);
  }
  return value.replace(/\/+$/, '');
}

/**
 * Where DIDs and handles are resolved: the public network unless
 * `ATPROTO_PLC_URL` (a PLC directory) or `ATPROTO_HANDLE_RESOLVER` (a service
 * answering `com.atproto.identity.resolveHandle`, such as a PDS) point
 * elsewhere, for example at a local test network like Atmosphere in a Box.
 */
export function identityEndpoints(env: Record<string, string | undefined> = processEnv()): IdentityEndpoints {
  const plc = env.ATPROTO_PLC_URL?.trim();
  const handles = env.ATPROTO_HANDLE_RESOLVER?.trim();
  return {
    plcUrl: plc ? endpointUrl('ATPROTO_PLC_URL', plc) : PUBLIC_PLC_DIRECTORY,
    handleResolver: handles ? endpointUrl('ATPROTO_HANDLE_RESOLVER', handles) : PUBLIC_HANDLE_RESOLVER,
    custom: Boolean(plc || handles),
  };
}

type DidDocument = {
  id?: string;
  alsoKnownAs?: string[];
  service?: Array<{ id: string; type: string; serviceEndpoint: string }>;
};

/** The DID document URL for a did:plc or did:web identifier. */
function didDocumentUrl(did: string, plcUrl: string): string {
  if (did.startsWith('did:plc:')) return `${plcUrl}/${did}`;
  const withoutPrefix = did.slice('did:web:'.length);
  const parts = withoutPrefix.split(':').map(decodeURIComponent);
  const domain = parts[0];
  // did:web:example.com → /.well-known/did.json; did:web:example.com:a:b → /a/b/did.json
  return parts.length === 1
    ? `https://${domain}/.well-known/did.json`
    : `https://${domain}/${parts.slice(1).join('/')}/did.json`;
}

function identityFromDocument(did: string, doc: DidDocument): ResolvedIdentity {
  const pdsService = doc.service?.find((s) => s.id === '#atproto_pds');
  if (!pdsService) {
    throw new Error(`No ATProto PDS service (#atproto_pds) found in DID document for ${did}`);
  }
  // Prefer the at:// alias as the canonical handle; fall back to the DID itself.
  const handle =
    doc.alsoKnownAs?.find((aka) => aka.startsWith('at://'))?.slice('at://'.length) ?? did;
  return { did, handle, pds: pdsService.serviceEndpoint };
}

/** Fetch and read a DID document directly from the PLC directory or the did:web host. */
async function resolveDidDirect(did: string, plcUrl: string, fetchFn: typeof fetch): Promise<ResolvedIdentity> {
  const url = didDocumentUrl(did, plcUrl);
  const res = await fetchFn(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch DID document at ${url}: ${res.status} ${res.statusText}`);
  }
  return identityFromDocument(did, (await res.json()) as DidDocument);
}

/** Resolve a handle to a DID through `com.atproto.identity.resolveHandle` on `resolver`. */
async function resolveHandleToDid(handle: string, resolver: string, fetchFn: typeof fetch): Promise<string> {
  const url = `${resolver}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`;
  const res = await fetchFn(url);
  if (!res.ok) {
    throw new Error(`Failed to resolve handle ${handle}: ${res.status} ${res.statusText}`);
  }
  const { did } = (await res.json()) as { did?: string };
  if (!did) throw new Error(`Handle ${handle} did not resolve to a DID`);
  return did;
}

/** Resolve through Slingshot's miniDoc endpoint. Throws on any failure. */
async function resolveViaSlingshot(
  identifier: string,
  base: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<ResolvedIdentity> {
  const url = `${base}/xrpc/com.bad-example.identity.resolveMiniDoc?identifier=${encodeURIComponent(identifier)}`;
  const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    throw new Error(`Failed to resolve identity: ${res.status} ${res.statusText}`);
  }
  const data = (await res.json()) as ResolvedIdentity;
  if (!data.did || !data.pds) {
    throw new Error('Invalid response from identity resolver');
  }
  return data;
}

/**
 * Resolve an AT Protocol handle or DID to its PDS URL.
 *
 * Tries Slingshot first when it is configured, then falls back to resolving
 * directly: a handle through the handle resolver (the public Bluesky AppView
 * by default), and a DID through the PLC directory (plc.directory by default)
 * or the did:web host. did:web identifiers always resolve directly. See
 * {@link identityEndpoints} for pointing these at another network.
 */
export async function resolveIdentity(
  identifier: string,
  options: ResolveOptions | string | null = {},
): Promise<ResolvedIdentity> {
  // A bare string is the Slingshot base URL, as in the original signature.
  const opts: ResolveOptions = typeof options === 'string' || options === null
    ? { resolverBase: options }
    : options;
  const fetchFn = opts.fetch ?? fetch;
  const endpoints = identityEndpoints();
  const plcUrl = opts.plcUrl ? endpointUrl('plcUrl', opts.plcUrl) : endpoints.plcUrl;
  const handleResolver = opts.handleResolver
    ? endpointUrl('handleResolver', opts.handleResolver)
    : endpoints.handleResolver;
  // Slingshot only knows the public network.
  const custom = endpoints.custom || Boolean(opts.plcUrl || opts.handleResolver);
  const base = opts.resolverBase === undefined ? (custom ? null : SLINGSHOT_RESOLVER) : opts.resolverBase;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (identifier.startsWith('did:web:')) {
    return resolveDidDirect(identifier, plcUrl, fetchFn);
  }

  if (base) {
    try {
      return await resolveViaSlingshot(identifier, base, fetchFn, timeoutMs);
    } catch {
      // Slingshot unavailable or returned nothing usable: resolve directly.
    }
  }

  if (identifier.startsWith('did:')) {
    return resolveDidDirect(identifier, plcUrl, fetchFn);
  }
  const did = await resolveHandleToDid(identifier, handleResolver, fetchFn);
  return resolveDidDirect(did, plcUrl, fetchFn);
}

/**
 * Log in to ATProto.
 * - If `pdsOverride` is supplied, skips identity resolution and hits that PDS directly.
 * - Otherwise uses the Slingshot resolver to find the correct PDS.
 */
export async function login(
  identifier: string,
  password: string,
  pdsOverride?: string
): Promise<Client> {
  const service = pdsOverride || (await resolveIdentity(identifier)).pds
  const session = await PasswordSession.login({
    service,
    identifier,
    password,
  })
  return new Client(session, { service: api.app.service })
}
