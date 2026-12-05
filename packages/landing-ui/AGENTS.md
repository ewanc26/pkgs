# AGENTS.md

## Purpose
The `@ewanc26/landing-ui` package provides the shared landing page layout, UI components, and CSS used across all `@ewanc26/*-web` projects (Malachite, Jasper, Opal, Bismuth, Tourmaline, etc.).

## Architectural Concepts
- **Svelte Component Library**: Compiled with `svelte-package`; exports a `LandingPage` component and supporting primitives consumed via workspace imports.
- **Shared Stylesheet**: `src/lib/landing.css` is exported as a named entry (`./landing.css`) and imported alongside the component tree.
- **Zero App Logic**: This package is purely presentational — no API calls, no ATProto integration, no routing.
- **Utility Dependency**: Depends on `@ewanc26/utils` for shared helper functions.

## Core Files
- `src/lib/index.ts`: Public API — exports all components and types.
- `src/lib/landing.css`: Base stylesheet for the landing page aesthetic.
- `src/lib/LandingPage.svelte`: Root layout component accepted by all web frontends.
- Tool building blocks, so every tool's web app differs only in what it offers:
  - `StepIndicator`, `StepCard`: the steps and each step's card.
  - `OfferingPicker`: cards for a tool's platforms or modes, from the same offering data its CLI uses.
  - `SignInForm`: browser (OAuth) sign-in by handle; an app-password form can be passed as `alternative`.
  - `FileDrop`, `OutcomePicker` (Preview / Save as JSON / Publish, worded as the CLIs' `chooseOutcome`).
  - `RunProgress`, `RunLog`, `RunSummary`, with `WaitBanner` for quota pauses.
  - `CliNote`: points large jobs at the CLI.
  - Types in `src/lib/tool.ts`. These are Svelte-only; `@ewanc26/landing-ui-react` has no ports yet.

## Instructions for Agents
- All public components and types must be re-exported from `src/lib/index.ts`.
- Do not add ATProto, routing, or server-side logic here — keep the package purely UI.
- Run `pnpm build` after changes before consuming apps will pick up updates via workspace resolution.
- Target Svelte 5 component patterns; peer dependency is `svelte >= 5.0.0`.

<!-- allowed-agents -->
## Allowed agents

Only **Claude** (Anthropic) and **Mistral** (Mistral AI) may be used as coding agents in this repository. This rule supersedes any earlier agent-attribution guidance in this file.

- Agent-assisted commits must credit only one of those agents:
  - `Co-Authored-By: Claude <noreply@anthropic.com>`
  - `Co-Authored-By: Mistral Vibe <vibe@mistral.ai>`
- Allowed agent footers are `🤖 Generated with [Claude Code](https://claude.com/claude-code)` and `🤖 Generated with [Mistral Vibe](https://mistral.ai)`.
- Do not add `Co-Authored-By:` trailers, `Generated with` footers, author names, or committer identities for any other agent or AI tool.
- Do not credit another agent in commit metadata.
