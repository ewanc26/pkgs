# Contributing to croft-click

The [croft.click](https://croft.click) site itself: the hub for all the tools (React Router, deployed on Vercel). It lives in the [ewanc26/pkgs](https://github.com/ewanc26/pkgs) monorepo.

Start with the [root contributing guide](../../CONTRIBUTING.md) for the workflow common to every package: development setup, commit style, the checks expected before opening a pull request, and the licence terms for contributions.

## Notes for this package

- The app consumes shared workspace packages (`croft-click-core`, `landing-ui`, `ui`), so after changing interface details, verify this app still builds (`vercel.json` config and all).
- The package carries its own `lexicons/` and `docs/` directories — record-shape changes should land with matching docs updates.
- Run this package's scripts from this directory (see `package.json`) or from the repo root with `pnpm --filter <package-name> <script>`.
- The tools are served from paths on croft.click (`/opal`, `/malachite` and so on). Each is still its own Vercel project, built with `paths.base` set to its path, and the `rewrites` in `vercel.json` proxy each path to that project's production `.vercel.app` domain. A new tool needs a rewrite pair here, a `paths.base`, and a host-scoped redirect from any old subdomain in its own `vercel.json`.
- `public/client-metadata.json` is the one OAuth client every tool shares: they share an origin, and so the browser's session store. Its `redirect_uris` list each tool's callback and its `scope` must include every tool's scope. Each tool asks only for its own scope when signing in, and `createBrowserOAuth` in `@ewanc26/atproto/oauth` signs in again when a session another tool started doesn't cover it.
