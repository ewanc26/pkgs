# Importing a Mii from a Pretendo Network ID (PNID)

Status: **no sanctioned third-party route confirmed. `fetchPnidMii` is not implemented.**
Fetched 2026-12-20. Nothing here was obtained by working around bot protection; the terms were read from Pretendo's public GitHub repository, not the challenged site.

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

## Terms and policies (read from Pretendo's public GitHub source)

`pretendo.network/terms/*` serves a Cloudflare challenge to `curl`, so the live pages were not
read. The same documents are public Markdown in `PretendoNetwork/website`
(`content/terms/terms-of-service.md`, last updated 2026-11-30, and `privacy.md`):

- The terms contain **no API terms, no rate limits and no grant of third-party access**. Item 9
  says Pretendo is "not responsible for any issues that may arise from the use of third-party
  services or any unauthorized/unsanctioned clients" and that "the only unofficial clients we
  support" are the Cemu and Azahar emulators. A web importer is neither.
- The privacy policy lists the account's "primary 'Mii' character" among the data Pretendo
  holds, and says content a user shares in public areas may be viewed by all users. It does not
  say Mii data of an arbitrary PNID may be fetched by third parties.
- Nothing in `developer-documentation`, `nintendo-wiki-gh-pages` or the account README
  documents the PNID API's routes. The route handlers exist only in the AGPL-3.0 account
  server source, which was deliberately not read.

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
