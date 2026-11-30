# AGENTS.md

## Purpose
`@ewanc26/ui-react` is the React port of the generic primitives in `@ewanc26/ui` (Svelte): cards, tabs, pagination, search, dropdown and the noise image. It is private and consumed from source through the workspace.

## Instructions for Agents
- Keep class names identical to the Svelte originals. Consuming apps rely on their existing Tailwind theme (`canvas-*`, `ink-*`, `primary-*`).
- Site-specific cards from `@ewanc26/ui` (Bluesky, Popfeed, Kibun, Tangled, profile, feed) are **not ported yet**. Port them only when a React app needs them.
- Components must render under `react-dom/server`. Keep browser-only work inside effects.
- Run `pnpm check && pnpm test` after changes. `src/smoke.test.tsx` renders every export.
- Do not publish. The package is `private: true`.

## Shared fixtures

- `src/fixtures.ts` holds shared sample data for previews, tests and mock UI states: documents, profiles and the loading/empty/populated document states.
- All fixture data is fabricated (`example.com` URLs, `did:plc:mock-*` identifiers). Never replace it with real account data.
- Import these from the package root (`mockDocuments`, `mockProfile`, `mockProfileBare`, `mockDocumentStates`).
