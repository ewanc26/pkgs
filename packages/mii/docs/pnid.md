# Importing a Mii from a Pretendo Network ID (PNID)

Status: **no sanctioned third-party route confirmed. `fetchPnidMii` is not implemented.**
Fetched 2026-12-20. Nothing here was obtained by working around bot protection.

## What was found

- Pretendo Nintendo Wiki, "NNID Server" — <https://nintendo-wiki.pretendo.network/docs/wiiu/account>
  (200 OK). Lists `GET /v1/api/people/<nnid>` and `GET /v1/api/miis` under routes needing no
  Bearer token, says responses are always XML, and says "the common client certificate is
  needed to connect to these servers". It documents no response schema for either route and
  does not say how Mii data is encoded.
- `PretendoNetwork/account` README (GitHub) — states the server replaces the NNID API and also
  contains "a dedicated PNID api service for getting details of PNIDs outside of the consoles
  (used by the website)". No routes, auth, rate limits or terms are documented there. The
  `developer-documentation` and `nintendo-wiki` repositories contain no PNID API pages.

## What could not be read

- `pretendo.network/terms/*` (privacy, terms of service) and `api.pretendo.cc`: served a
  Cloudflare "Just a moment..." challenge to a plain `curl` with an honest User-Agent.
  Not retried or bypassed. Pretendo's terms on third-party/automated use and any rate limits
  are therefore **unknown**.
- The account server's route handlers (AGPL-3.0 source) were deliberately not read:
  the task forbids borrowing from that code and documentation is the sanctioned source.

## Consequences

- The wiki route for another user's PNID goes through the console-style NNID interface with the
  Wii U common client certificate. Using a Nintendo console certificate from a third-party web
  or Node client is not a route Pretendo documents for outside use, so it is **not used**.
- The PNID API is the only intended outside-the-console service, but it is behind a bot
  challenge, its routes are undocumented here, and `GET /v1/user` (own Mii) would need the
  user's credentials. Without terms permitting it, we stop.

## Fallback (what ships)

Import a pasted or uploaded 96-byte `.ffsd` file through the FFSD codec (strict, then
lenient), with `source { format: "wiiu", origin: "file" }`. A PNID importer can be added once a
maintainer obtains Pretendo's written permission or documented public route; the design in the
task (injectable fetch, structured errors, identifying fields stripped, no caching, deliberate
user action) stays valid and is recorded in the package README roadmap.
