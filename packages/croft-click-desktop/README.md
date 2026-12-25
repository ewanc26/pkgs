# croft.click desktop

A native desktop wrapper for the croft.click tools, built with Tauri 2 (Rust shell) and Svelte. It is private to this monorepo and is not published to npm.

**Status: preview.** The shell, shared sign-in and the complete Malachite flow (Last.fm CSV and Spotify JSON, with progress, stop and resume) are in place, and Bismuth, Geode, Tourmaline and Jasper are included on the main branch (not yet in a release). The other tools are listed in the picker as Phase 2 work. Unsigned preview builds are published on GitHub Releases with a signed Tauri updater manifest; OS code signing and notarisation are not enabled yet. See [Signing and release](#signing-and-release).

## Why this exists

The croft.click web tools are sometimes flagged as "unsafe" by browser-smart-screen heuristics on the `.click` domain, even though Google Safe Browsing, VirusTotal and Norton report them clean. A local app sidesteps that and removes the Node and `npx` requirement for people who are not developers. Everything runs on the machine the app is installed on.

Related issue: [#124 Desktop wrapper app for the importers](https://github.com/ewanc26/pkgs/issues/124). It asks for Malachite first, Tauri 2, local-only privacy, and (for later phases) background/tray operation, hide-on-close, auto-resume, start-on-login and notifications. Those extras are deliberately left to Phase 2+ so the Malachite spike stays small. Hasharium is out of scope for v1.

## Architecture

```
packages/croft-click-desktop/
├── src/                      Svelte 5 frontend (Vite + Tailwind 4 + landing-ui styles)
│   ├── App.svelte            shell, session restore, header, privacy footer
│   └── lib/
│       ├── assets/           croft.click brand + tool icons copied from packages/croft-click
│       ├── components/       ToolPicker, SignInPanel, ErrorPanel, MalachiteFlow, BismuthFlow, GeodeFlow, JasperFlow, TourmalineFlow
│       ├── bismuth/          publication listing and conversion, safe file names
│       ├── geode/            emoji preview and import over the Geode library
│       ├── jasper/           Instagram export preview, account comparison and import
│       ├── tourmaline/       reads and counts Teal plays with Tourmaline's code
│       ├── config/           OAuth client metadata and tool list
│       ├── diagnostics/      plain-language errors + redacted support report
│       ├── files/            native dialog, drag/drop reading, save log, clipboard
│       ├── keychain/         chunked keychain-backed storage
│       ├── malachite/        batch stop gate, import orchestration, saved progress
│       └── oauth/            OAuthClient setup, keychain stores, session serialisation
└── src-tauri/                Tauri 2 Rust shell
    ├── src/keychain.rs       macOS Keychain / Windows Credential Manager / Secret Service
    ├── src/files.rs          reads chosen/dropped export files; writes saved logs
    ├── src/oauth.rs          one-shot loopback callback listener on 127.0.0.1:8770
    └── src/lib.rs            app_info command + plugin/handler wiring
```

### Frontend calls the libraries directly

The webview runs the browser-compatible TypeScript tools straight from `@ewanc26/croft-click-core` (and the other tool packages in Phase 2). There is no Node sidecar, no bundled Node runtime and nothing is downloaded at runtime.

- Malachite uses the core parsers, converters, deduplication, CAR sync check, `publishRecords` and Rocksky cross-post helpers. The desktop layer only adds file loading through the Rust shell and the UI orchestration.
- Native pieces are minimal Rust commands: keychain get/set/delete, reading text export files with extension and size limits, writing a saved log, and the loopback OAuth listener.
- No CLI behaviour or web app was refactored for Phase 1. If a Phase 2 tool has only a CLI entry point, a minimal programmatic API will be extracted in its own package first, keeping CLI behaviour unchanged and tests green.

### Bismuth

- No sign-in and no writes: it reads public records from the account's own PDS. Account lookup uses the same identity resolution as sign-in (so did:web and the sandbox variables work).
- **A publication:** enter a handle or DID, pick one of its `site.standard.publication` records, then save every document that points at it as `{rkey}.md` into a folder you choose. Existing files are never replaced; they are listed as skipped.
- **A JSON file:** one `site.standard.document`, or Leaflet, Pckt or Offprint content, converted with a preview, save and copy.
- Limits: images are not downloaded, Leaflet and Offprint images come out with empty links, and block types Bismuth has no converter for (galleries, polls, Leaflet sub-pages and Pckt Bluesky embeds among them) are replaced by a comment and the document is flagged. Pckt content stored in a blob only works in the publication option. Documents whose `site` is a web address, not a publication record, are not listed. There is no drag and drop, pasting, or stop button.
- Unlike bismuth-web, no `click.croft.toolkit.use` record is written.
- The conversion comes from `@ewanc26/bismuth/browser`, which leaves the Node file writing in the CLI out.

### Geode

- Needs the shared sign-in. Reading, planning and writing are all `@ewanc26/geode`, as in geode-web and the CLI.
- Choose a ZIP or a single image, name the pack (optionally a description and a name prefix), and preview: the preview only reads the account. Import then writes a blob and `blue.moji.collection.item` per emoji, a pack and pack entries, and one `click.croft.toolkit.use` record with the count.
- Stop ends after the emoji being written. Running it again skips what is there. Replacing an emoji of the same name is off unless ticked.
- If the server stops accepting the sign-in, the run ends at once rather than failing every remaining emoji.
- The Rust side reads only ZIP, PNG, APNG, GIF and WebP files, up to 256 MB. There is no drag and drop and no thumbnails.

### Jasper

- Choose one Instagram export ZIP (JSON format) and it counts posts, stories, photos, videos, posts left out for missing media and the date range. This unpacks no photo or video and sends nothing.
- Optionally, enter a handle to see how many of those posts are already on Grain or Spark, matched by date and time from the account's public records.
- Signed in, it imports to Grain or Spark with `runImport` from `@ewanc26/jasper/browser`: posts already there are skipped, a Grain post goes in as one commit, Stop keeps what is done, and running the same file again on the same account carries on. At most about 800 are imported a day from one file, counted per target. A photo over 1 MB is not imported to Grain. A Spark post that will not fit whole (more than 12 photos, video with photos, two videos, a non-MP4 video, a photo over 5 MB, a video over 300 MB) is not imported at all. The whole export is unpacked first, and Stop takes effect after that.
- An export with undated entries is not imported, as they could not be recognised as duplicates later.
- The content security policy allows `blob:` images and media, which Jasper needs to measure them.

### Tourmaline

- A first version. No sign-in and no writes: enter a handle or DID and it reads that account's public Teal plays.
- Uses Tourmaline's own fetching (repository export, falling back to record pages), deduplication and aggregation, imported from `packages/tourmaline/src/lib`.
- Shows totals, top artists, tracks and albums, days listened, longest run of days, busiest hour and date range, for all time only.
- Not included: artist lookups and therefore genres, mood, era, obscurity and personality; charts, comparisons, date ranges and share images. Those stay on the web.
- Stop cancels the download. Minutes are estimated (3.5 for a play with no length, at most an hour). A record page that hits a rate limit, server fault or dropped connection is retried up to five times, waiting as long as the server asks or else backing off, and never for more than five minutes at once. A page gets 55 seconds to answer. The export gives way to record pages after 55 seconds with nothing received.

### OAuth and identity

- Uses `@atproto/oauth-client`'s `OAuthClient` with a custom runtime (`JoseKey` ES256 for DPoP) and custom state/session stores backed by the OS keychain. `BrowserOAuthClient` is not used because it hardcodes IndexedDB.
- Loopback redirect: `http://127.0.0.1:8770/oauth/callback`. The CLIs use 8765-8769, so 8770 avoids clashing with a CLI running at the same time.
- Client metadata is built locally as an RFC 8252 native loopback client (`http://localhost?redirect_uri=...&scope=...`) with `token_endpoint_auth_method: none`, `application_type: native` and `dpop_bound_access_tokens: true`. No hosted client metadata document is needed.
- **oauth.croft.click:** the hosted node is a Cloudflare Worker that helps console apps sign in by opening the PDS sign-in page, receiving the OAuth callback and proxying requests, keeping sessions in memory for up to 30 days. It is not referenced by current repository code, and the desktop app does **not** route tokens or requests through it. The desktop app talks directly to each user's PDS over loopback and stores tokens locally in the keychain. Nothing needs to be added to `oauth.croft.click` for the desktop app.
- One sign-in is shared across all tools. The client asks for the union of the scopes every CLI requests, including `repo:click.croft.toolkit.use`, `repo:fm.teal.feed.play`, `repo:fm.teal.alpha.feed.play` and `repo:app.rocksky.scrobble`. A granted scope list that misses any required scope is rejected and the session is revoked.
- Tokens and state live only in the OS keychain (service name `croft.click desktop`), never in plain files. Values are split into 700-character chunks with generation metadata because Windows Credential Manager caps a generic credential blob at 2560 bytes. Session DPoP keys are stored as a private JWK inside the keychain JSON and rebuilt into a signing key on restore.
- Sign out revokes the active session with the PDS where possible, clears every known session and the index entry from the keychain, and clears in-memory OAuth state.
- Optional local-network testing: `ATPROTO_PLC_URL` and `ATPROTO_HANDLE_RESOLVER` are read from the environment by the Rust `app_info` command and passed to the identity resolver and OAuth client (with HTTP allowed). This lets the desktop app sign in to an [Atmosphere in a Box](https://tangled.org/kandake.africa/atmosphereinabox) sandbox, as `CONTRIBUTING.md` describes. Phase 1 verified the Malachite flow against a local sandbox at the desktop module and Svelte UI level (Chromium with Tauri IPC stubbed); launching the macOS app itself against the sandbox still requires `aiab access enable` (or equivalent relay, CA trust and hosts entries) for WKWebView.

### Malachite import

- Sources: Last.fm CSV (one file) and Spotify JSON (one or more files, or a folder; folders prefer `StreamingHistory*` files). Paths come from native pickers or Tauri drag-and-drop; the Rust side reads files as UTF-8 text with a 512 MB total and 2000-file cap and refuses unexpected extensions. Nothing is uploaded to a project server.
- Runs `fetchExistingRecords` (CAR export), `filterNewRecords`, `deduplicateInputRecords` and `sortRecords`, then `publishRecords` and optional Rocksky cross-post. It logs a `click.croft.toolkit.use` record after a successful write, like the web app.
- **Resume:** Malachite never slices by a numeric start index, which avoids the #283 double-skip bug. Resume is based on what is actually in the user's repository: records already in Teal are filtered out on every run. The app stores a small `SavedImportState` progress record in `localStorage` (no tokens, no file contents), keyed by a fingerprint of source, options and file name/size/mtime, to show a resume banner and progress message. "Fresh start" clears it and re-checks records. A dry run never writes or clears saved progress. Unlike the CLI, the desktop app does not require a confirmation flag to resume; starting the same import simply skips existing records.
- **Stop:** `publishRecords` checks `isCancelled` before each batch and aborts in-flight requests when it returns true. The desktop flow wraps that in a batch stop gate: once the user presses Stop, cancellation is reported only between batches, so the batch currently being written finishes cleanly and nothing after it starts. Stopping during the sync check or a quota wait cancels sooner because no write is in flight. A stop during the Rocksky step after Teal finishes still shows the Teal result.
- Options mirror the web import flow: dry run, reverse order, cross-post to Rocksky, fresh start, and an Advanced "Danger Zone" toggle with the same warning text.
- Live progress comes from `publishRecords` progress callbacks (records processed, total, batch number, rate-limit waits) rendered with `landing-ui`'s `RunProgress`/`RunLog`. The log view supports copy and save. Quota waits show a countdown and a "Try now" button when the limiter permits it.
- Malachite CLI-only modes (Apple Music, YouTube Music, ListenBrainz, combined, deduplicate, polish, cleanup, tidy) are not part of the Phase 1 spike. The Phase 2 scope decision for Malachite should be confirmed after review.

### Sign in browser specifics

Opening the PDS authorisation URL uses `tauri-plugin-opener`. The system browser handles the sign-in page, and the Rust loopback listener receives `/oauth/callback`. The listener only binds `127.0.0.1:8770`, accepts a single callback, returns an escaped HTML page (it never echoes the code), and has a five-minute timeout plus a Cancel action. Tokens are exchanged by the webview afterwards and stored in the keychain. The browser may need cookies enabled for the PDS during sign-in; errors mention that in plain language.

### Privacy wording

The app and footer say: "Everything runs locally on this computer. No analytics, no tracking, no server storage." The tool picker expands this to note that tokens live in the OS keychain, never in plain files, and that network requests go only to the user's own server and the services the tools use. No analytics or crash reporting SDK is included. Logs stay in the window until the user copies or saves them. Diagnostics copy never includes tokens, file contents or log contents.

### Accessibility and copy

- Full keyboard navigation with visible `:focus-visible` outlines, a skip link, semantic headings, form labels and `aria-live`/`role=status`/`role=log` announcements for status, errors, progress and copied/saved feedback.
- No JavaScript animation library; Svelte transitions are avoided, and `@media (prefers-reduced-motion: reduce)` collapses CSS animation and transition durations.
- Layout uses `rem` sizing and responsive grids so OS/browser text scaling is respected; the window is resizable down to 700x560.
- en-GB spelling throughout ("cancelled", "colour", "licence"), and no em dashes in interface copy.
- Errors have a plain-language sentence and an expandable "Technical details" block with a stack. "Copy diagnostics" builds a sanitised report (JWTs, bearer/DPoP headers, query/JSON tokens, private keys and long opaque strings are redacted) and includes only app version, platform, tool, step, time and sanitised error text.

## Phase plan

### Phase 1 (this branch, ready for review)

- Architecture note (this README).
- Shell, tool picker, shared OAuth sign-in and keychain storage.
- Malachite end to end on macOS: sign in, pick a Last.fm CSV or Spotify JSON export, import with live progress, stop after the current batch, resume, log copy/save, diagnostics.
- Unit tests for pure desktop modules (scope union, metadata, diagnostics redaction, chunked keychain, batch stop gate, session key round-trip, import fingerprint, Spotify file selection) and Rust loopback tests.

### Phase 2 (after Phase 1 review)

- Bismuth, Geode and a first Tourmaline: done, see [Bismuth](#bismuth), [Geode](#geode) and [Tourmaline](#tourmaline).
- Still to add behind the same shell:
  - Opal: its record keys are undecided ([#236](https://github.com/ewanc26/pkgs/issues/236)).
  - rock-tumbl: its archive reader works on file system paths, which a webview does not have.
- For any tool that only has a CLI entry point, extract a minimal programmatic API in that package without changing CLI behaviour, with tests.
- Shared tool flows: file/folder pickers and drag/drop for tools that accept uploads, progress and clean-batch stop, resume where the CLI supports it, readable logs. Decide per-tool scope with the maintainer before building.
- Phase 2 extras from #124: tray/background behaviour, hide on close while running, auto-resume, start on login, notifications. Keep these opt-in and accessible; privacy wording stays truthful when background mode is off.
- Revisit whether Malachite should also expose its CLI-only modes in desktop.

### Phase 3 (in progress)

- CI and release workflow (`.github/workflows/desktop.yml`) builds macOS universal, Windows x64 and Linux x64 (AppImage and `.deb`) on pull requests touching the desktop package or its workspace dependencies, with desktop-specific checks and Rust tests (the crate has its own `[workspace]`, so root `cargo test` does not cover it). Pushing a `croft-click-desktop/v*` tag publishes a GitHub Release with signed updater artefacts and `latest.json`.
- The Tauri updater plugin, signing key and release manifest are configured; see [Tauri updater](#tauri-updater). No update-check UI is wired into the app yet.
- Code signing and notarisation remain to be enabled when certificates and secrets are available.

## Signing and release

No certificates are assumed to exist yet. Builds must be labelled as unsigned previews until signing is enabled. The signing steps below are kept ready to enable; no secrets or signing identities are committed.

### Release workflow

`.github/workflows/desktop.yml` runs desktop checks and the macOS, Windows and Linux build matrix on pull requests that touch the package or its workspace dependencies. Pushing a tag matching `croft-click-desktop/v*` runs the same matrix and publishes a GitHub Release. The current preview tag is `croft-click-desktop/v0.1.1`.

Each release is labelled as an unsigned preview (OS-level signing is still skipped) and contains:

| Platform                        | Artefacts                                                                                                                   |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| macOS (Apple Silicon and Intel) | `croft-click-desktop-<version>-macos-universal-unsigned.dmg`                                                                |
| Windows x64                     | `croft-click-desktop-<version>-windows-x64-unsigned-setup.exe` and `croft-click-desktop-<version>-windows-x64-unsigned.msi` |
| Linux x64                       | `croft-click-desktop-<version>-linux-x64-unsigned.AppImage` and `croft-click-desktop-<version>-linux-x64-unsigned.deb`      |

It also attaches the Tauri updater artefacts (macOS `.app.tar.gz`, Windows NSIS `.exe`, Linux `.AppImage`), their `.sig` files, `latest.json` and `SHA256SUMS.txt`. The same manifest is copied to the rolling `croft-click-desktop/latest` pre-release that the app's updater endpoint reads. The workflow skips OS code signing while no certificate secrets are configured; the steps below remain the checklist for enabling it. The croft.click homepage links to the current release.

### Targets

| Platform | Targets                                                                  | Format               |
| -------- | ------------------------------------------------------------------------ | -------------------- |
| macOS    | Apple Silicon (`aarch64-apple-darwin`) and Intel (`x86_64-apple-darwin`) | `.dmg` / `.app`      |
| Windows  | x64                                                                      | `.msi` / NSIS `.exe` |
| Linux    | x64                                                                      | AppImage and `.deb`  |

### macOS

- Sign with a **Developer ID Application** certificate (`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD` GitHub Actions secrets; certificate imported into a temporary keychain in CI, never committed).
- Enable hardened runtime (`bundle.macOS.hardenedRuntime: true`, already set in `tauri.conf.json`) and use the minimal entitlements file `src-tauri/entitlements.plist` (currently an empty dictionary: the app is not sandboxed and needs no extra entitlements for outbound HTTPS, loopback listener or generic Keychain items). Review any addition before notarisation.
- Notarise with `notarytool` using App Store Connect API key secrets (`APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH`) or Apple ID app-specific password secrets, then staple the ticket. Tauri's macOS bundler supports these via environment variables.
- Build both architectures (matrix or universal). Minimum system version is macOS 11.0.
- Unsigned builds are ad-hoc signed only and must be labelled "unsigned preview"; do not present them as notarised.

### Windows

- Sign the application binaries and installer with **Authenticode** (SHA-256, timestamped via a trusted RFC 3161 timestamp server) in CI. Certificate and password come only from GitHub Actions secrets (Tauri's `WINDOWS_CERTIFICATE` and `WINDOWS_CERTIFICATE_PASSWORD`, decoded to a temporary PFX in the runner, or a thumbprint configured in `bundle.windows`). Never commit a `.pfx`, password or base64 blob.
- **SmartScreen reality:** a new code-signing certificate has no reputation. Windows SmartScreen may still show "Windows protected your PC" for early downloads even when the signature is valid, until Microsoft builds reputation from download volume and age (or with an EV certificate, which has immediate reputation but higher cost and verification). The README and release notes must explain this plainly and tell people to check the publisher name rather than disable SmartScreen globally. Signing proves the publisher and stops tampering; it does not instantly remove all warnings.
- Unsigned builds, if certificates are unavailable, are clearly named and labelled in release notes; the release workflow should skip signing rather than fail silently.

### Linux

- Build AppImage and `.deb`. Linux packages are unsigned unless a GPG key is configured later; label them clearly and publish SHA-256 checksums.

### Tauri updater

- `tauri-plugin-updater` is registered in `src-tauri/src/lib.rs` with `updater:default` in the main window capability, and `bundle.createUpdaterArtifacts: true` is set in `tauri.conf.json`. `@tauri-apps/plugin-updater` is installed for a future update UI.
- The updater public key lives in `plugins.updater.pubkey` in `tauri.conf.json`. The private key and its password live only in GitHub Actions secrets (`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`); the release build exports them only for tag builds. Back up the private key offline; losing it means existing installs cannot verify future updates.
- `requireSignedVersion: true` is enabled. The Tauri CLI embeds the app version in the signed trusted comment, so a tampered manifest cannot pair a new version with an older signed artefact.
- The endpoint is `https://github.com/ewanc26/pkgs/releases/download/croft-click-desktop%2Flatest/latest.json`, served from the rolling prerelease tag `croft-click-desktop/latest`. Each release uploads a new `latest.json` there and to the versioned release, while signed updater bundles stay on the immutable versioned release. This avoids `/releases/latest` because other packages in this monorepo also publish GitHub Releases.
- `packages/croft-click-desktop/scripts/release-manifest.mjs` builds `latest.json` from the signed `.sig` files. Supported targets are `darwin-aarch64`, `darwin-x86_64` (both pointing at the universal macOS `.app.tar.gz`), `windows-x86_64` (NSIS setup `.exe`) and `linux-x86_64` (AppImage). `.deb` and `.msi` remain manual installers.
- The app checks for updates only when code calls the updater API; no background check or update UI exists yet. Updater verification is separate from OS code signing, so unsigned preview warnings still apply.

### Release hygiene

- GitHub Releases only; attach SHA-256 checksums and clearly mark unsigned artefacts.
- Keep the rolling `croft-click-desktop/latest` pre-release pointing at the newest `latest.json`, and never delete or rotate the updater key without re-signing every release users can update from.
- The root CI workflow is unchanged and runs this private package's build/check/type-check/test once merged.
- Keep branch history linear with rebase merges and small commits.

## Decisions made (and open questions)

- **App name:** "croft.click" is used as the product name (`productName` in `tauri.conf.json`, window title). Confirm if a different name is wanted.
- **Certificates:** assumed unavailable for now; unsigned builds are labelled as such and the signing steps above are ready to enable.
- **Rust vs. frontend split:** frontend imports the TypeScript tool libraries directly; Rust only handles keychain, native file reading, log saving and the loopback OAuth listener.
- **Loopback port 8770:** avoids the CLIs' 8765-8769.
- **OAuth node:** desktop uses direct loopback RFC 8252 and does not use `oauth.croft.click` or need its own hosted client metadata document. The metadata is local in the loopback client ID.
- **One shared sign-in:** client metadata embeds the union of all tools' scopes up front; sign out clears all sessions from the keychain.
- **Keychain chunking:** 700-character chunks with generation keys so Windows Credential Manager limits are not hit; the keychain holds OAuth state too, so no plain files are created.
- **DPoP key:** `JoseKey` from `@atproto/jwk-jose` instead of `WebcryptoKey`, because its private JWK survives JSON serialisation to the keychain and can be rebuilt into a signing key on restore.
- **Resume:** existing-records filtering plus a local progress record, no positional slicing (avoids double-skipping). The CLI's confirmation flag is not needed because the desktop flow is interactive and skips what is already in the repo.
- **Stop:** gated to finish the current write batch, then stop cleanly.
- **No analytics, no tracking, no server storage**; logs are local, copied or saved only on request.
- **Picker:** tools that are not wired in are visible but disabled with a "Phase 2" badge so the home screen is complete without pretending they work.
- **Dev builds:** OS signing and notarisation are still pending; Tauri updater signing and manifests are configured for tagged releases.

## Development

Requirements: Node 24.x, pnpm ≥ 9, Rust 1.90+ and the Tauri 2 prerequisites for the platform. The package has its own Cargo workspace, so root `cargo test` does not include it.

```sh
pnpm --filter croft-click-desktop install
pnpm --filter croft-click-desktop test
pnpm --filter croft-click-desktop check
pnpm --filter croft-click-desktop build
cd packages/croft-click-desktop/src-tauri && cargo test
pnpm --filter croft-click-desktop tauri dev
```

For Atmosphere in a Box testing, set `ATPROTO_PLC_URL` and `ATPROTO_HANDLE_RESOLVER` before launching the app and make the sandbox hostnames and CA reachable to the app (for example with `aiab access enable`). Never test PDS writes against a real account.

## Licence

The package follows the monorepo: TypeScript/Svelte is AGPL-3.0-only and the Rust crate is MIT. `src-tauri/Cargo.toml` declares MIT for the Rust shell. Copyright (C) 2026 Ewan Croft.
