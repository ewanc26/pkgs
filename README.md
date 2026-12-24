# pkgs

Ewan's personal package monorepo — TypeScript/Svelte packages managed with [pnpm workspaces](https://pnpm.io/workspaces), Rust tools via [Cargo](https://doc.rust-lang.org/cargo/reference/workspaces.html) + [Nix flake](https://nixos.wiki/wiki/Flakes), and Python utilities.

Full documentation at **[docs.ewancroft.uk](https://docs.ewancroft.uk/projects/pkgs)**.

## Packages

| Package                                                            | Description                                                          |
| ------------------------------------------------------------------ | -------------------------------------------------------------------- |
| [`@ewanc26/tid`](./packages/tid)                                   | Zero-dependency AT Protocol TID generation                           |
| [`@ewanc26/atproto`](./packages/atproto)                           | AT Protocol service layer                                            |
| [`@ewanc26/ui`](./packages/ui)                                     | Svelte UI component library                                          |
| [`@ewanc26/tui`](./packages/tui)                                   | Ink terminal interface shared by the command-line importers          |
| [`@ewanc26/utils`](./packages/utils)                               | Shared utility functions                                             |
| [`@ewanc26/noise`](./packages/noise)                               | Deterministic value-noise generation                                 |
| [`@ewanc26/noise-avatar`](./packages/noise-avatar)                 | Noise-based avatar generation                                        |
| [`@ewanc26/bismuth`](./packages/bismuth)                           | Convert `pub.leaflet` / `site.standard.document` records to Markdown |
| [`@ewanc26/svelte-standard-site`](./packages/svelte-standard-site) | SvelteKit library for `site.standard.*` AT Protocol records          |
| [`@ewanc26/pds-landing`](./packages/pds-landing)                   | Svelte components for an AT Protocol PDS landing page                |
| [`@ewanc26/supporters`](./packages/supporters)                     | Ko-fi supporter display backed by AT Protocol                        |
| [`@ewanc26/wafrn-theme`](./packages/wafrn-theme)                   | WAFRN CSS theme — Catppuccin terminal aesthetic                      |
| [`@ewanc26/tangled-sync`](./packages/tangled-sync)                 | CLI for syncing GitHub repos to Tangled                              |
| [`@ewanc26/geode`](./packages/geode)                               | Import a ZIP of images as a Colibri Social emoji pack (CLI)          |
| [`geode-web`](./packages/geode-web)                                | Import a ZIP of images as a Colibri Social emoji pack (web frontend, private) |
| [`@ewanc26/mii`](./packages/mii)                                   | Wii and Wii U Mii codec with AT Protocol records                     |
| [`mii-web`](./packages/mii-web)                                    | Wii and Wii U Mii editor (web frontend, private)                     |
| [`malachite`](./packages/malachite)                                | Music listening history → AT Protocol scrobble importer (CLI)        |
| [`malachite-web`](./packages/malachite-web)                        | Music listening history → AT Protocol scrobble importer (web frontend, private) |
| [`croft-click-desktop`](./packages/croft-click-desktop)            | Native desktop app for the croft.click tools (Tauri 2 + Svelte, private) |
| [`nix-config-tools`](./packages/nix-config-tools)                  | Nix config management tools (Rust)                                   |
| [`llm-analyser`](./packages/llm-analyser)                          | `.docx` analysis with Ollama (Python)                                |
| [`@ewanc26/rock-tumbl`](./packages/rock-tumbl)                     | Starter package for rock-tumbl                                       |

## Try the tools

Several of these packages ship as free, browser-based apps — no accounts, no tracking, nothing leaves your machine except to your own PDS. They live at **[croft.click](https://croft.click)**:

| Tool                                              | What it does                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------ |
| [Malachite](https://croft.click/malachite)        | Import Last.fm and Spotify listening history into Teal              |
| [Opal](https://croft.click/opal)                  | Convert Twitter, Mastodon, Threads, and Nostr posts to Bluesky      |
| [Jasper](https://croft.click/jasper)              | Import Instagram photos, stories, and videos to Grain or Spark      |
| [Bismuth](https://croft.click/bismuth)            | Convert ATProto richtext-block documents to Markdown                |
| [Tourmaline](https://croft.click/tourmaline)      | Analyse your Teal.fm scrobbles and find your listener archetype     |
| [rock-tumbl](https://croft.click/rock-tumbl)      | Convert Tumblr blog exports into Standard.site documents            |
| [geode](https://croft.click/geode)                | Turn a ZIP of images into a Colibri Social emoji pack               |
| [@mii](https://croft.click/mii)                   | Make Wii and Wii U era Miis and keep them on your own account       |

## Support

All of this is free and open source, built and maintained in my spare time. If any of it is useful to you, a one-off tip or a monthly sponsorship keeps it going:

[![Ko-fi](https://img.shields.io/badge/Ko--fi-F16061?style=for-the-badge&logo=ko-fi&logoColor=white)](https://ko-fi.com/ewancroft)
[![GitHub Sponsors](https://img.shields.io/badge/GitHub%20Sponsors-30363D?style=for-the-badge&logo=github&logoColor=white)](https://github.com/sponsors/ewanc26)
[![Liberapay](https://img.shields.io/badge/Liberapay-A60000?style=for-the-badge&logo=liberapay&logoColor=white)](https://liberapay.com/ewanc26/)

Not up for that? Starring the repo, filing a good bug report, or pointing someone at [croft.click](https://croft.click) helps just as much.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and the checks required before opening a pull request.

## Licence

AGPL-3.0-only (TypeScript/Svelte) · MIT (Rust)

Copyright (C) 2026 Ewan Croft (ewanc26).

## Star History

<a href="https://www.star-history.com/?repos=ewanc26%2Fpkgs&type=date&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=ewanc26/pkgs&type=date&theme=dark&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=ewanc26/pkgs&type=date&legend=bottom-right" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=ewanc26/pkgs&type=date&legend=bottom-right" />
 </picture>
</a>
