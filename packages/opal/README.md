# opal

Convert microblog posts from Twitter, Mastodon, Threads, and Nostr to AT Protocol Bluesky posts.

---

## Installation

```bash
pnpm add @ewanc26/opal
```

---

## Usage

```bash
# Convert Twitter archive
opal --source twitter --input tweets.js --output posts.json

# Convert Mastodon outbox
opal --source mastodon --input outbox.json --output posts.json

# Convert and publish to Bluesky
opal --source twitter --input tweets.js --publish

# Dry run
opal --source twitter --input tweets.js --publish --dry-run
```

```typescript
import { convertData, parseTwitterArchive } from '@ewanc26/opal';

// For Twitter: extract the JSON array from the JS wrapper first
const raw = await readFile('tweets.js', 'utf-8');
const data = parseTwitterArchive(raw);

// For other platforms: just parse the JSON
// const data = JSON.parse(raw);

const result = convertData('twitter', data);

console.log(result.posts);   // MicroblogPost[]
console.log(result.skipped);  // number of skipped posts
console.log(result.errors);   // parsing errors
```

---

## Supported Platforms

| Platform | Input format | Notes |
|----------|-------------|-------|
| Twitter/X | `tweets.js` from data export | Text, media refs, replies, quotes |
| Mastodon | `outbox.json` (ActivityPub) or CSV export | HTML stripped to plain text |
| Threads | JSON export | Limited data available from Meta |
| Nostr | Event JSON array (kind 1) | Text notes, reply/quote tags |

---

## API

| Function | Description |
|----------|-------------|
| `convertData(source, data)` | Parse and convert posts from pre-parsed platform data |
| `parseTwitterArchive(raw)` | Extract JSON array from Twitter archive JS wrapper |
| `convertTwitter(data)` | Parse Twitter archive data |
| `convertMastodon(data)` | Parse Mastodon outbox/CSV data |
| `convertThreads(data)` | Parse Threads export data |
| `convertNostr(data)` | Parse Nostr event data |
| `splitToThread(post)` | Split a long post into a Bluesky thread |
| `publishRecords(agent, posts, dryRun, callbacks)` | Publish posts to AT Protocol |
| `logToolkitUse(agent, postsImported)` | Write the `click.croft.toolkit.use` record (count and time only) the CLI and web app add after publishing |

---

## Notes

- Posts exceeding the 300-grapheme AT Protocol limit are automatically split into Bluesky threads
- HTML content from Mastodon is stripped to plain text
- Links, mentions, and hashtags are converted to ATProto facets where possible
- Original timestamps are preserved using TID-based record keys
- The library entry has zero Node.js dependencies — safe for browser use

---

Part of the @ewanc26/pkgs monorepo.

License: AGPL-3.0-only

## Related projects

Part of the [croft.click](https://croft.click) toolkit — free, browser-based tools for moving your data onto the AT Protocol:

- [Malachite](https://croft.click/malachite) — Import Last.fm and Spotify listening history into Teal.
- [Jasper](https://croft.click/jasper) — Import Instagram photos, stories, and videos to Grain or Spark.
- [Bismuth](https://croft.click/bismuth) — Convert ATProto richtext-block documents to Markdown.
- [Tourmaline](https://croft.click/tourmaline) — Analyse your Teal.fm scrobbles and find your listener archetype.

## Support

This is free and open source, built and maintained in my spare time. If it's useful to you, a [one-off tip on Ko-fi](https://ko-fi.com/ewancroft), a [recurring donation on Liberapay](https://liberapay.com/ewanc26/) or a [monthly sponsorship](https://github.com/sponsors/ewanc26) helps keep it maintained. A star on the repo or a mention to someone who'd use it helps just as much.

## Trademark

“AT Protocol”, “atproto”, and “atprotocol” are trademarks of Bluesky Social PBC.
This project is independent and is not affiliated with or endorsed by Bluesky
Social PBC; the terms are used only to describe compatibility. See the
[AT Protocol trademark policy](https://atproto.com/about/trademarks/atproto-trademark-policy)
and this repository's [TRADEMARKS.md](../../TRADEMARKS.md).

## Updating

`opal self-update` installs the newest version from npm or GitHub, whichever is
higher; add `--check` to only look. `opal` also prints a notice when an update is
available; set `EWANC26_NO_UPDATE_CHECK` to turn that off. See
[`@ewanc26/self-update`](../self-update/README.md).

## Terminal interface

Run `opal` with no arguments in a terminal for a guided flow: choose the export,
drag in the file, then preview, convert or publish. Publishing shows a progress
bar and a countdown during rate-limit waits. Pipes, CI, `--non-interactive` and
`--no-tui` keep the plain output. The interface needs Node 22 or later.

`opal tui` runs the same menus, prompts and progress on the whole screen.
PgUp and PgDn scroll what has been printed, and the last 10,000 lines are
printed to your terminal on closing. It takes the same options, and wherever
`opal` would print plain text, so does `opal tui`.
