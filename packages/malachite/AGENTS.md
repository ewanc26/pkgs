# AGENTS.md

## Purpose
`@ewanc26/malachite` is a CLI tool and library for importing listening history from Last.fm (CSV), Spotify (JSON), and YouTube Music (Google Takeout) into AT Protocol as `fm.teal.feed.play` records. It handles OAuth authentication, deduplication via CAR-based record fetching, and rate limiting.

## Architectural Concepts
- **Dual Interface**: Ships both a CLI (`bin: malachite`) and a library entry point (`./core`) for use by other packages (e.g. `malachite-web`, `jasper`).
- **OAuth**: Uses `@atproto/oauth-client-node` for authenticated PDS writes; supports `did:web` resolution.
- **TID Generation**: Depends on `@ewanc26/tid` for synchronous AT Protocol TID generation.
- **Deduplication**: Fetches existing records via CAR bundles (`@ipld/car`, `@ipld/dag-cbor`) before posting to avoid duplicates.
- **Source Parsers**: Separate parsers for Last.fm CSV, Spotify JSON, and YouTube Music Takeout (handles the `Watched ` prefix and ` - Topic` artist suffix).

## Core Files
- `src/index.ts`: CLI entry point.
- `src/core/index.ts`: Library API — importable by other packages.
- `src/parsers/`: Source-specific import parsers (lastfm, spotify, youtube-music).
- `src/atproto/`: ATProto write and deduplication logic.

## Instructions for Agents
- Run `pnpm run build` after changes; `malachite-web` and `jasper-web` depend on the compiled `dist/`.
- Run `pnpm test` to execute the Node.js test suite after any parser or deduplication changes.
- Keep `src/core/index.ts` exports stable — it is the public library API consumed by web frontends.
- The YouTube Music parser must handle: the `Watched ` title prefix, `header: "YouTube Music"` filtering, the ` - Topic` artist suffix (stripped, not stored), and podcast episodes (skipped). `cleanYouTubeArtistName` in the core does the stripping for both new imports and the `cleanup` repair mode.
- `songsOnly` (CLI `--songs-only`, web "Songs only") keeps just `<Artist> - Topic` channels, which is the only reliable way to drop videos on ordinary channels; it is opt-in because it also drops music artists upload themselves.

<!-- allowed-agents -->
## Allowed agents

Only **Claude** (Anthropic) and **Mistral** (Mistral AI) may be used as coding agents in this repository. This rule supersedes any earlier agent-attribution guidance in this file.

- Agent-assisted commits must credit only one of those agents:
  - `Co-Authored-By: Claude <noreply@anthropic.com>`
  - `Co-Authored-By: Mistral Vibe <vibe@mistral.ai>`
- Allowed agent footers are `🤖 Generated with [Claude Code](https://claude.com/claude-code)` and `🤖 Generated with [Mistral Vibe](https://mistral.ai)`.
- Do not add `Co-Authored-By:` trailers, `Generated with` footers, author names, or committer identities for any other agent or AI tool.
- Do not credit another agent in commit metadata.
