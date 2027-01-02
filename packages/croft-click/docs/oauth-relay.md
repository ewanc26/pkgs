# Console sign-in: client metadata, callback page and relay

The Wii U clients approve sign-in on a phone, and need three things hosted on
croft.click. The full design is
[`docs/oauth.md` in ewanc26/murmur](https://github.com/ewanc26/murmur/blob/main/docs/oauth.md).

| Piece           | Path                                        |
| --------------- | ------------------------------------------- |
| Client metadata | `/oauth/cobalt/client-metadata.json`        |
| Callback page   | `/oauth/cobalt/callback`                    |
| Deposit a reply | `POST /xrpc/click.croft.oauth.putCallback`  |
| Collect a reply | `POST /xrpc/click.croft.oauth.takeCallback` |

The metadata is a byte-for-byte copy of `docs/oauth-client-metadata.json` in
ewanc26/cobalt. When that changes, copy it again and update the hash in
`src/lib/oauth/metadata.test.ts`. Murmur and Indigo have no document here yet.

## Store

The relay needs Upstash Redis, set by one of these pairs:

- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`
- `KV_REST_API_URL` and `KV_REST_API_TOKEN`

Nothing is provisioned. Without a pair, both procedures answer `503`, and the
callback page offers the typed code.

An entry is written with `SET NX EX` and read with `GETDEL`, and lasts five
minutes. Keys are named by the SHA-384 of the `state` or address. A claim key
remains after the read, so a `state` cannot be used again until it expires, five
minutes after the deposit.

## Limits

Ten deposits a minute for each address; forty reads a minute for each address
and for each `state`; 10,000 live entries. Rate limits count in fixed
one-minute windows, so up to twice the limit can pass across a boundary.

## Logging

The relay logs no bodies, `state` or `code`. The platform's own request logs are
outside this code and can record query strings on the callback path when an
authorisation server does not support `response_mode=fragment`. Check this
before relying on it.
