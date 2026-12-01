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
  /** Slingshot base URL. Set to `null` to skip Slingshot and resolve directly. */
  resolverBase?: string | null;
  /** Fetch implementation (defaults to the global `fetch`). */
  fetch?: typeof fetch;
  /** Per-attempt timeout for the Slingshot request, in milliseconds. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const PUBLIC_BSKY_API = 'https://public.api.bsky.app';

type DidDocument = {
  id?: string;
  alsoKnownAs?: string[];
  service?: Array<{ id: string; type: string; serviceEndpoint: string }>;
};

/** The DID document URL for a did:plc or did:web identifier. */
function didDocumentUrl(did: string): string {
  if (did.startsWith('did:plc:')) return `https://plc.directory/${did}`;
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

/** Fetch and read a DID document directly from plc.directory or the did:web host. */
async function resolveDidDirect(did: string, fetchFn: typeof fetch): Promise<ResolvedIdentity> {
  const url = didDocumentUrl(did);
  const res = await fetchFn(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch DID document at ${url}: ${res.status} ${res.statusText}`);
  }
  return identityFromDocument(did, (await res.json()) as DidDocument);
}

/** Resolve a handle to a DID through the public Bluesky AppView. */
async function resolveHandleToDid(handle: string, fetchFn: typeof fetch): Promise<string> {
  const url = `${PUBLIC_BSKY_API}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`;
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
 * directly: a handle through the public Bluesky AppView, and a DID through
 * plc.directory or the did:web host. did:web identifiers always resolve
 * directly.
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
  const base = opts.resolverBase === undefined ? SLINGSHOT_RESOLVER : opts.resolverBase;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (identifier.startsWith('did:web:')) {
    return resolveDidDirect(identifier, fetchFn);
  }

  if (base) {
    try {
      return await resolveViaSlingshot(identifier, base, fetchFn, timeoutMs);
    } catch {
      // Slingshot unavailable or returned nothing usable: resolve directly.
    }
  }

  if (identifier.startsWith('did:')) {
    return resolveDidDirect(identifier, fetchFn);
  }
  const did = await resolveHandleToDid(identifier, fetchFn);
  return resolveDidDirect(did, fetchFn);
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
