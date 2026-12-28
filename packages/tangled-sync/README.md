# @ewanc26/tangled-sync

CLI tool that clones all repositories under a GitHub user, pushes them to Tangled mirrors, injects a Tangled mirror link into each README, and publishes `sh.tangled.repo` records to AT Protocol.

```bash
pnpm add -g @ewanc26/tangled-sync
# or
npx @ewanc26/tangled-sync
```

Full documentation at **[docs.ewancroft.uk](https://docs.ewancroft.uk/projects/tangled-sync)**.

## Related projects

Other packages in this monorepo:

- [`@ewanc26/atproto`](../atproto) — AT Protocol service layer.
- [`@ewanc26/tid`](../tid) — Zero-dependency AT Protocol TID generation.

Also worth a look: [croft.click](https://croft.click) — free, browser-based tools for moving your data onto the AT Protocol.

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

`tangled-sync self-update` installs the newest version from npm or GitHub, whichever is
higher; add `--check` to only look. `tangled-sync` also prints a notice when an update is
available; set `EWANC26_NO_UPDATE_CHECK` to turn that off. See
[`@ewanc26/self-update`](../self-update/README.md).

## Terminal interface

Run `tangled-sync` without `--force` or `--dry-run` in a terminal to choose between a
preview and a sync; it asks before pushing, then runs with plain output.
Scheduled and piped runs behave as before.

Pipes, CI, `--non-interactive` and `--no-tui` keep the plain output. The interface
needs Node 22 or later.

`tangled-sync tui` asks its questions on the whole screen, then closes it and
syncs in plain text, so that Ctrl+C can still interrupt git.
