# AGENTS.md

## Purpose

The `@ewanc26/croft-click` package acts as a web directory for AT Protocol import tools developed by Ewan Croft.

## Architectural Concepts

- **React Router Application**: Provides a web-based directory interface, prerendered to static HTML.
- **Project Cataloging**: Serves as a central hub or directory for various AT Protocol-related import utilities.

## Core Files

- `app/routes/`: React Router routes; `app/routes.ts` is the route table.
- `app/routes/api.toolkit-usage.ts`: Cached, server-side network-wide toolkit usage summary.
- `app/lib/toolkit-usage.ts`: Pure validation, historical duplicate suppression, and aggregation.
- `app/lib/server/toolkit-usage.ts`: Relay discovery, identity/PDS resolution, bounded pagination, and SSRF checks.
- `app/lib/data/projects.ts`: Canonical project cards used by the page, stats, and relationship graph.
- `app/lib/server/billing/`: Draft DID handshake, Stripe webhook verification and entitlement logic for the paid service. Not wired to routes yet; see `docs/billing.md`.
- `lexicons/`: Source schemas for `click.croft.toolkit.use` and each tool union member.
- `app/root.tsx`: Root HTML shell and head links; `app/app.css`: design tokens.
- `react-router.config.ts` and `vite.config.ts`: React Router, Vite and Vercel preset configuration.

## Instructions for Agents

- When updating the directory, ensure content follows the established UI/UX patterns.
- This is a React 19 application on React Router 7 framework mode, prerendered and deployed on Vercel.
- Maintain consistent branding and styling using Tailwind CSS utilities on the tokens in `app/app.css`.
- Toolkit usage records are authored in each user's repository. Never regress the stats card to reading only the operator repository. Discover repositories with `com.atproto.sync.listReposByCollection`, then read and validate each authoritative PDS with strict concurrency, pagination, timeout, and SSRF bounds.
- Keep usage publication owned by the tool's core success path. Route UIs must not repeat a write already performed by their core function. The aggregator retains a narrow two-second compatibility dedupe for historical Jasper/Tourmaline double-writes.
- Keep `click.croft.toolkit.use`, every `click.croft.tools.*` union member, `app/lib/toolkit-usage.ts`, OAuth scopes, writers, tests, and user-facing descriptions synchronized.
- The public summary endpoint must return aggregates rather than raw user records and use shared-cache headers to avoid turning page traffic into unbounded relay/PDS traffic.
- New catalogue entries need a `projects.ts` record, checked-in logo, `llms.txt` entry, and relationship-graph placement when applicable. Verify the linked production origin rather than adding placeholder URLs.

<!-- allowed-agents -->
## Allowed agents

Only **Claude** (Anthropic) and **Mistral** (Mistral AI) may be used as coding agents in this repository. This rule supersedes any earlier agent-attribution guidance in this file.

- Agent-assisted commits must credit only one of those agents:
  - `Co-Authored-By: Claude <noreply@anthropic.com>`
  - `Co-Authored-By: Mistral Vibe <vibe@mistral.ai>`
- Allowed agent footers are `🤖 Generated with [Claude Code](https://claude.com/claude-code)` and `🤖 Generated with [Mistral Vibe](https://mistral.ai)`.
- Do not add `Co-Authored-By:` trailers, `Generated with` footers, author names, or committer identities for any other agent or AI tool.
- Do not credit another agent in commit metadata.
