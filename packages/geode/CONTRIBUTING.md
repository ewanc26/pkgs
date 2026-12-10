# Contributing to geode

geode imports a ZIP of images as a Colibri Social emoji pack. It lives in the [ewanc26/pkgs](https://github.com/ewanc26/pkgs) monorepo.

Start with the [root contributing guide](../../CONTRIBUTING.md) for the workflow common to every package: development setup, commit style, the checks expected before opening a pull request, and the licence terms for contributions.

## Notes for this package

- The record shapes in `src/bluemoji.ts` copy Colibri's own Bluemoji writer (`packages/sdk/src/emoji/providers/bluemoji.ts` in [colibri-social/colibri.social](https://github.com/colibri-social/colibri.social)). Check there before changing them, and keep the test that pins them.
- `src/archive.ts`, `src/emoji.ts`, `src/plan.ts` and `src/bluemoji.ts` use no Node APIs, so a web frontend can share them. Keep it that way.
- The OAuth port (8769) and scope in `src/auth.ts` are part of the client id; changing either signs everyone out.
- Run this package's scripts from this directory (see `package.json`) or from the repo root with `pnpm --filter @ewanc26/geode <script>`.
