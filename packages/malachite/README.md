<p align="center">
  <img src="assets/logo/Malachite.svg" alt="Malachite" width="120" />
</p>

# malachite

Import your music listening history to AT Protocol as `fm.teal.feed.play` records, from Last.fm, Spotify, Apple Music, YouTube Music, or ListenBrainz. Web interface at [croft.click/malachite](https://croft.click/malachite).

Full documentation at **[docs.ewancroft.uk](https://docs.ewancroft.uk/projects/malachite)**.

## Terminal interface

Run `malachite` in a terminal for menus, prompts, a progress bar and a live
countdown during rate-limit waits. Ctrl+C stops after the current batch; press it
again to force quit. Pipes, CI and `--non-interactive` get plain text output, as
does `--no-tui`. The interface needs Node 22 or later.

`malachite tui` runs the same menus, prompts and progress on the whole screen.
PgUp and PgDn scroll what has been printed, and the last 10,000 lines are
printed to your terminal when the run ends. `tui` comes first, then the same
options (`malachite tui -v`), and wherever `malachite` would print plain text, so
does `malachite tui`.

In a terminal, malachite also tells the terminal what it is doing, with escape
sequences that terminals which don't know them ignore. This holds with
`--non-interactive` and `--no-tui` too, so an unattended run still shows its
progress; output to a pipe or in CI gets none of it:

- **Status** ([OSC 7501](https://www.superlogical.com/rex/docs/build/program-status)):
  working with a percentage, waiting for an answer (a question, a sign-in or a
  yes/no), and how the run ended. In [Rex](https://www.superlogical.com/rex) this
  shows in the tab and the Dock, and asks for attention when a prompt waits.
- **Window title**: what it is doing and how far along, restored on exit.
- **Progress bar** in the tab or taskbar (OSC 9;4), in terminals known to draw
  it: Rex, Ghostty, WezTerm, Windows Terminal, ConEmu and iTerm2 3.6 or later.
- **Links** (OSC 8): plan files, backups and logs can be opened with a click.
- **Restart** ([OSC 7577](https://www.superlogical.com/rex/docs/build/program-resume)):
  when the terminal restarts, it can run the same command again. The command is
  the one you started, with the answers you gave in the menus. For an import or
  tidy it includes `--yes` only after you confirmed; otherwise the restarted run
  asks again. Deduplicate, polish, cleanup and the Danger Zone always ask again,
  since the plan they work out after a restart may differ from the one you saw.
  It never includes `--fresh`, so an import carries on where it stopped, and
  after a Last.fm fetch it fetches again rather than reading the old download. A run that took a
  Last.fm API key or ListenBrainz token from a flag or a prompt doesn't report,
  because the terminal would store the key in plain text. Keys from
  `LASTFM_API_KEY` or `LISTENBRAINZ_TOKEN` come back with your shell.

`NO_PROGRAM_STATUS=1` turns all of this off.

Rex restarts only commands a trust rule allows. Add this rule to `init.lua`
(`~/.config/rex/init.lua`):

```lua
rex.set("resume.trust.malachite", {
  -- The absolute path malachite runs from: the npm bin link, or the single-file build.
  command = { "/home/you/malachite/dist/malachite.mjs" },
  flags = {
    ["--mode"] = { "keep", values = 1 }, ["-m"] = { "keep", values = 1 },
    ["--input"] = { "keep", values = 1 }, ["--file"] = { "keep", values = 1 }, ["-i"] = { "keep", values = 1 },
    ["--dry-run"] = "keep",
    ["--yes"] = "keep", ["-y"] = "keep",
    ["--reverse"] = "keep", ["--reverse-chronological"] = "keep", ["-r"] = "keep",
    ["--fresh"] = "drop",
    ["--rocksky"] = "keep",
    ["--dedup-window"] = { "keep", values = 1 },
    ["--spotify-input"] = { "keep", values = 1 }, ["--spotify-file"] = { "keep", values = 1 },
    ["--youtube-input"] = { "keep", values = 1 },
    ["--songs-only"] = "keep",
    ["--listenbrainz-input"] = { "keep", values = 1 },
    ["--lastfm-user"] = { "keep", values = 1 },
    ["--apple-input"] = { "keep", values = 1 },
    ["--apple-daily-tracks"] = { "keep", values = 1 },
    ["--apple-library"] = { "keep", values = 1 },
    ["--apple-raw-plays"] = "keep",
    ["--enrich"] = "keep",
    ["--apple-storefront"] = { "keep", values = 1 },
    ["--apple-artist-overrides"] = { "keep", values = 1 },
    ["--tidy-fields"] = { "keep", values = 1 },
    ["--spotify-export"] = { "keep", values = 1 },
    ["--tidy-artist-mbids"] = "keep",
    ["--musicbrainz-batch-size"] = { "keep", values = 1 },
    ["--recording-lookup"] = { "keep", values = 1 },
    ["--unresolved-apple"] = { "keep", values = 1 },
    ["--allow-unresolved-apple"] = "drop",
    ["--canonical-artists"] = "keep",
    ["--artist-overrides"] = { "keep", values = 1 },
    ["--allow-musicbrainz-gaps"] = "keep",
    ["--match-primary-artist"] = "keep",
    ["--danger-zone"] = "keep",
    ["--dev"] = "keep",
    ["--handle"] = { "keep", values = 1 }, ["--identifier"] = { "keep", values = 1 },
    ["--verbose"] = "keep", ["-v"] = "keep",
    ["--quiet"] = "keep", ["-q"] = "keep",
    ["--non-interactive"] = "keep",
  },
})
```

Malachite reports itself by the absolute path it was started from: the script,
when it is executable, or else `node` followed by the script. Make the
single-file build executable (`chmod +x malachite.mjs`) so the rule above
matches it.

Put that absolute path in `command`. Rex 1.0.2 doesn't match a rule that names
the program, such as `"malachite.mjs"`, to a script that reports its path, even
when the script is on `PATH`. To see the path and whether the rule trusts it,
list the records of the pane malachite runs in, from another pane:

```sh
rex block call -b BLOCK program_resume_records
```

## Fetching directly from Last.fm or ListenBrainz

You don't need an export file for either service:

- **Last.fm:** `malachite --lastfm-user <name> --lastfm-api-key <key>` (or `LASTFM_API_KEY`). Free key: <https://www.last.fm/api/account/create>.
- **ListenBrainz:** set `LISTENBRAINZ_TOKEN` and run `malachite -m listenbrainz`. The `--listenbrainz-token <token>` flag also works, but a token typed on the command line is saved in your shell history and visible to other users in the process list, so prefer the environment variable. The free user token is on <https://listenbrainz.org/settings/>. The token is sent only to `api.listenbrainz.org`, and it isn't written to disk. The fetched listens are saved to the state directory as a `.jsonl` file, which is deleted when the run ends. If the run is killed first, the file stays there. A restart fetches again rather than reusing it.

In the web app, both fetches are offered under the file drop zones. The Last.fm key and the ListenBrainz token are kept in this browser's local storage only.

## Enrichment, Apple Music and artist names

The CLI caches `--enrich` lookups in the Malachite cache directory: MusicBrainz
matches and Apple catalogue (iTunes Search) answers for 30 days, and confirmed
"no match" answers for 7. Requests that failed because a service was
unreachable are never cached, so the next run asks again. Answers are reusable
after a dry run or after declining publication. `--clear-all-caches` also
clears them.

Apple Music's Play Activity export logs every pause, scrub and resume as a
separate row. Malachite merges the segments of one listen, ignores play-start
and lyrics events, and drops listens played for less than half the track (or
four minutes), as Last.fm does. Pass `--apple-raw-plays` to import every
segment as its own play.

With `--enrich`, plays that still have no artist are looked up in Apple's
catalogue: title + album first, then the title alone, in the play's own
storefront and then in the account's other storefronts. Those come from the
countries in `--apple-daily-tracks` (most-played first), or from
`--apple-storefront ru,am`; Play Activity often leaves the storefront empty,
and releases sold in one country are missing from another's.

For plays no lookup can attribute (tracks gone from the catalogue, titles too
generic to search for), `--apple-artist-overrides overrides.json` takes a JSON
list such as `[{"title": "…", "album": "…", "artist": "…"}]` (`album` is
optional); only plays without an artist are filled.

Apple Music plays that still have no artist stop the import by default, so
nothing is published unattributed. `--unresolved-apple skip` leaves them out
and saves them to `unresolved-apple-*.jsonl` in the logs directory for review;
`--unresolved-apple allow` (or `--allow-unresolved-apple`) publishes them
without an artist.

`--canonical-artists` rewrites artist names to their MusicBrainz names (the
artist's own spelling, such as "Чайковский" for "Tchaikovsky") and adds artist
MBIDs, both in the import and, in memory only, in the existing records it is
compared against. A spelling is only rewritten when it exactly matches one
artist's name or alias. Results are cached for 30 days (misses for 7), and
lookups that fail because MusicBrainz is unreachable are retried on the next
run rather than cached.

MusicBrainz lookups run in batches, and each step logs what it is doing, how
many requests it needs, and an estimate of the time left. A batch that gets no
answer is retried as a batch in up to two more rounds instead of being split
into one request per name. Names still unanswered after that are skipped for
the run; a real import with `--canonical-artists` then stops before publishing
(pass `--allow-musicbrainz-gaps` to publish those names as they are), while a
dry run only reports them.

Plays that are already in Teal with no artist can be filled in once with
`-m tidy --fill-artists` (with `artists` in `--tidy-fields`). It looks each one
up with the same lookup `--enrich` uses on import: MusicBrainz, or ListenBrainz
with `--recording-lookup listenbrainz`. Plays from Apple Music are also tried in
Apple's catalogue first, as `--enrich` does. Only the artist is taken from the
match. Release, recording and ISRC are left to the other tidy steps, which check
the release title before using a release MBID. It is opt-in because the
lookups are paced (about one request a second for MusicBrainz), so a large
library takes a while. Records still without an artist after the lookup are
left as they are.

Spotify plays already in Teal were published with their end time, because Spotify's export records when each play ended. Teal's `playedTime` is when playback began. To move them to their start times, run `-m tidy --spotify-export <export> --dry-run` (add `-y` only after reviewing the plan). `<export>` is the Spotify extended streaming history file or folder, since the export is the only place `ms_played` is kept. The start is the end time minus `ms_played`. Each play is written back under its existing rkey, so its URI and any likes stay the same. Only plays whose stored time matches an export row are moved. Plays already moved are left alone, and a rerun won't move them twice. `play-start` is opt-in: it isn't in the default `--tidy-fields`. `--spotify-export` on its own runs only `play-start`; pass `--tidy-fields` to combine it with other fields.

Run this before re-importing a Spotify export with the current version. A re-import compares start times, so it wouldn't match plays still stored at their end time, and any play longer than the 60-second dedup window would be published a second time. So a Spotify import refuses to run while Spotify plays in Teal are still at their end time, and says which command to run first. Plays from other exports that aren't in this one don't block it. Afterwards, `-m deduplicate` will catch any copies that other sources already made.

A tidy run that you stop, or cancel at the confirmation, has already saved its plan: the `tidy-plan-….jsonl` file in the logs directory, one line per record with the before and after values. Apply that file without planning again with `-m tidy --apply-plan <file>`. Each record is checked against the repository as it is now: only those still as the plan saw them are written, and any already updated are skipped, so after a stop run the same command again. A plan written for another account is refused, and planning options are ignored.

## Publication rate limiting

Malachite automatically learns the PDS write quota from response headers and
keeps a 15% safety headroom buffer. An import that fits the quota available now
runs at full speed; larger ones are paced.

Bluesky's PDS also allows 35,000 write points a day per account (a create costs
3, an update 2, a delete 1) but does not advertise what is left of it. Every
writing CLI command (imports, tidy, polish, deduplicate) keeps a ledger of the
points it spent on an account in the last 24 hours, shared between commands
and restarts in the state directory, and stops at 85% of the budget so a live
scrobbler writing to the same account keeps the rest. Each account has its own
ledger. The web app can't read it, so its writes aren't counted.

If the PDS refuses a write (HTTP 429), Malachite waits until the time the server
names. If it names none, it retries after a minute, doubling up to 15 minutes.
The terminal shows when it will resume: press Enter to try again at once, or
Ctrl+C to stop and resume later. The web app shows the same countdown with a
**Try now** button.

For a PDS you control, the CLI also exposes Danger Zone mode. It disables that
safety buffer and uses all observed quota:

```sh
pnpm start -i lastfm.csv --danger-zone
```

Danger Zone may rate-limit every user on a shared PDS. The PDS still enforces
its own limit. Leave the option unset to use fully automatic pacing. The web app
has the same option under import options as
**Danger Zone → Use all observed quota**.

For an unattended run, or a PDS you share, you can ask the import to stop
instead of pausing when the next batch would use the reserved share of the
write quota, or when the PDS is refusing writes:

```sh
pnpm start -i lastfm.csv --stop-at-margin
```

It saves progress and exits. Re-run the same command later to resume. This is
off by default, so an unattended run without the flag keeps waiting, as before.

The check uses the quota the PDS reports. If the PDS reports the reserve as
used, the import stops even when the real bucket may still have room. Leave the
flag off if you would rather it keep going. The web app has the same option under
import options as **Stop instead of waiting**, also off by default. The web app
keeps its count of the daily budget in the browser, so writes made from another
browser, another tab importing at the same time, or the CLI are not counted.

## Deduplication & sync guarantees

Malachite treats two play records as the same listen using a single shared key
(`@ewanc26/croft-click-core`): the **normalized artist**, **normalized track**,
and a **canonical timestamp**. Normalization is case-insensitive,
punctuation-insensitive, and applies Unicode **NFKC** equivalence first, so
`Dagames`/`DAGames`, `jack stauber's`/`jack stauber's` (curly vs straight
apostrophe), and `Bru-C`/`Bru-C` (non-breaking vs regular hyphen) all collapse
onto one key **without** rewriting the casing of the stored record.

Timestamps are parsed and re-emitted as canonical ISO 8601, so the same instant
scrobbled as `2026-07-17T11:39:14Z` and `2026-07-17T11:39:14.000Z` hashes to one
record key and publishes a byte-identical `playedTime`.

Beyond exact keys, the sync and cleanup paths also fold together records that
share artist + track within a **±60 second** window — the conservative
"cross-source overlap / double-fire" tolerance (a deliberate replay of a short
track after the window is preserved as a real listen). This window is
configurable via the `windowMs`/`--dedup-window` option.

With `--canonical-artists`, the `deduplicate` mode also compares artist names
by their MusicBrainz names (in memory only), catching copies such as
"Tchaikovsky" / "Чайковский" that two services spelled differently; the `combined`
import applies the same names to every source before merging them.

The check against existing records matches by the primary artist, so "A feat.
B" and "A" for the same track at the same time are one listen. `deduplicate`
and the `combined` merge compare the full first credit unless you pass
`--match-primary-artist`.

The historical `deduplicate` mode (`--mode deduplicate`) is **dry-run first**:
it fetches your repo via CAR, builds a reviewable plan that keeps the richest
copy of each duplicate cluster (MusicBrainz IDs, ISRC, duration preferred) and
marks the rest for deletion, then prompts for confirmation before deleting
anything with `com.atproto.repo.deleteRecord`.

The `cleanup` mode (`--mode cleanup`) repairs YouTube imports made before
issue #205 was fixed. It fetches your repo via CAR, shows every
`fm.teal.feed.play` record whose artist still says `<Artist> - Topic`, and
rewrites those records in place after asking. Record keys are kept, so nothing
is re-dated or duplicated, and the originals are saved to
`malachite-cleanup-backup-<timestamp>.json` before anything is written (the web
app downloads the same file). Imports themselves now strip that suffix and skip
podcast episodes as they load.

A YouTube import also takes `--songs-only` (or **Songs only** in the web app):
that keeps just the tracks published through Google's auto-generated
`<Artist> - Topic` channels, which drops podcasts and other videos on ordinary
channels — and, unavoidably, music artists uploaded to their own channel.

## Cross-posting to Rocksky

[Rocksky](https://rocksky.app) reads its own `app.rocksky.scrobble` records
rather than `fm.teal.feed.play`. With `--rocksky` (or **Cross-post to Rocksky**
in the web app), Malachite also writes each play as a Rocksky scrobble, so the
same history shows up in both.

```sh
pnpm start -i lastfm.csv --rocksky
pnpm start -m polish --rocksky        # cross-post plays already in teal
pnpm start -m deduplicate --rocksky   # also dedupe Rocksky scrobbles
```

Before writing, Malachite reads your existing Rocksky scrobbles via CAR export
and skips any play Rocksky already has, using the same ±60 second matching as
the teal sync. It also skips plays that Rocksky itself pushed to teal, and plays
with no artist, since Rocksky needs one. Rocksky's lexicon requires an album and
a duration too. When an export has neither, Malachite writes an empty album and
a duration of 0, which is what Rocksky's own importer does.

Each scrobble costs the same PDS write quota as a teal play, so a cross-posted
import takes roughly twice as long.

If you have Rocksky's Teal.fm mirror turned on, leave `--rocksky` off. The
mirror already copies new teal plays into Rocksky, and running both can leave
duplicates.

OAuth sign-ins from before this option existed don't include permission to
write Rocksky records. Run `malachite --login` again, or sign out and back
in on the web, to grant it.

## Related projects

Part of the [croft.click](https://croft.click) toolkit — free, browser-based tools for moving your data onto the AT Protocol:

- [Opal](https://croft.click/opal) — Convert Twitter, Mastodon, Threads, and Nostr posts to Bluesky.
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

## Licence

AGPL-3.0-only.

## Updating

`malachite self-update` installs the newest version from npm or GitHub, whichever is
higher; add `--check` to only look. `malachite` also prints a notice when an update is
available; set `EWANC26_NO_UPDATE_CHECK` to turn that off. See
[`@ewanc26/self-update`](../self-update/README.md).
