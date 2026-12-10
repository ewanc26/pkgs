# Contributing to geode-web

Web frontend for [geode](../geode): import a ZIP of images as a Colibri Social emoji pack, in the browser. It lives in the [ewanc26/pkgs](https://github.com/ewanc26/pkgs) monorepo.

Start with the [root contributing guide](../../CONTRIBUTING.md) for the workflow common to every package: development setup, commit style, the checks expected before opening a pull request, and the licence terms for contributions.

## Notes for this package

- Reading the ZIP, planning and writing all come from `@ewanc26/geode`; this package holds only the page and its wiring (`src/lib/core`). Fix behaviour there, so the CLI gets it too.
- The OAuth scope in `src/lib/core/oauth.ts` must be part of the scope in `croft-click/public/client-metadata.json`, the one OAuth client every croft.click tool shares.
- `pnpm dev` serves on `http://127.0.0.1:5177/geode` (the app always runs under its croft.click base path), and the dev OAuth client redirects to `/geode/import` there.
- Run this package's scripts from this directory (see `package.json`) or from the repo root with `pnpm --filter @ewanc26/geode-web <script>`.
