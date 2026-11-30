# AGENTS.md

## Purpose
`@ewanc26/landing-ui-react` is the React port of `@ewanc26/landing-ui` (Svelte): section heading, support block, quota wait banner, debounced search and the run guard (wake lock and unload warning). It is private and consumed from source through the workspace.

## Instructions for Agents
- Stay presentational. The search input takes its lookup as a `search` prop, so the package makes no network calls.
- `useRunGuard(active)` is the React form of `guardRun()`. Keep the two behaviourally identical.
- `LandingLayout`/`LandingPage` from the Svelte package are **not ported yet**.
- Run `pnpm check && pnpm test` after changes. `src/smoke.test.tsx` covers each export.
- Do not publish. The package is `private: true`.
