import type { Client } from '@atproto/lex';
import { createTransport, type MiiSession, type Transport } from '@ewanc26/mii';

/** The OAuth session the browser client wraps, as a Transport for the @ewanc26/mii helpers. */
export function transportOf(client: Client): Transport {
	return createTransport(client.agent as unknown as MiiSession);
}
