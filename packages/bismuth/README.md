# @ewanc26/bismuth

Convert richtext-block documents from the [Standard.site](https://standard.site) platform ecosystem to Markdown. Supports all three publishing platforms:

- **[Leaflet](https://github.com/hyperlink-academy/leaflet)** (`pub.leaflet.*`) — as stored in `site.standard.document` ATProto records
- **Pckt** (`blog.pckt.*`) — inline and blob-mode content
- **Offprint** (`app.offprint.*`) — including task lists, web embeds, and coloured highlights

Full documentation is available at **[https://docs.ewancroft.uk/projects/bismuth](https://docs.ewancroft.uk/projects/bismuth)**.

## Related projects

Part of the [croft.click](https://croft.click) toolkit — free, browser-based tools for moving your data onto the AT Protocol:

- [Malachite](https://croft.click/malachite) — Import Last.fm and Spotify listening history into Teal.
- [Opal](https://croft.click/opal) — Convert Twitter, Mastodon, Threads, and Nostr posts to Bluesky.
- [Jasper](https://croft.click/jasper) — Import Instagram photos, stories, and videos to Grain or Spark.
- [Tourmaline](https://croft.click/tourmaline) — Analyse your Teal.fm scrobbles and find your listener archetype.

## Support

This is free and open source, built and maintained in my spare time. If it's useful to you, a [one-off tip on Ko-fi](https://ko-fi.com/ewancroft), a [recurring donation on Liberapay](https://liberapay.com/ewanc26/) or a [monthly sponsorship](https://github.com/sponsors/ewanc26) helps keep it maintained. A star on the repo or a mention to someone who'd use it helps just as much.

## Trademark

“AT Protocol”, “atproto”, and “atprotocol” are trademarks of Bluesky Social PBC.
This project is independent and is not affiliated with or endorsed by Bluesky
Social PBC; the terms are used only to describe compatibility. See the
[AT Protocol trademark policy](https://atproto.com/about/trademarks/atproto-trademark-policy)
and this repository's [TRADEMARKS.md](../../TRADEMARKS.md).

## Licence

AGPL-3.0-only

## Updating

`bismuth self-update` installs the newest version from npm or GitHub, whichever is
higher; add `--check` to only look. `bismuth` also prints a notice when an update is
available; set `EWANC26_NO_UPDATE_CHECK` to turn that off. See
[`@ewanc26/self-update`](../self-update/README.md).

## Terminal interface

Run `bismuth` with no arguments in a terminal to be asked which file to convert or
which publication to fetch. Piping works as before.

Pipes, CI, `--non-interactive` and `--no-tui` keep the plain output. The interface
needs Node 22 or later.

`bismuth tui` asks the same questions on the whole screen. The Markdown is then
written as plain text, as `bismuth` writes it. It takes no file or options: it asks
for them. To convert a file called `tui`, run `bismuth ./tui`.
