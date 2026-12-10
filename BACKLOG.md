# Backlog

The single source of truth for where this project stands. Read it at the start of every
session and update it before you finish (see "Working with the backlog" in AGENTS.md).

Last updated: 2026-12-10

## Project goal

my-code is a UI for coding agents (for example `kiro-cli`). It runs in the browser and as a
desktop app (Electron), sharing one React + shadcn/ui frontend. A local Node backend does the
things a browser cannot: starting agent processes, file access, streaming output.

## Current state

Scaffold is in place and merged (PR #1). Nothing agent-specific is built yet.

| Area | State |
|---|---|
| `web/` | Vite + React 19 + Tailwind 4 + shadcn/ui (Base UI, nova preset). One starter page showing backend connection status. Only the `button` component is added. |
| `server/` | `startServer()` on 127.0.0.1: `GET /api/health`, WebSocket `/ws` that echoes messages, serves `web/dist` with SPA fallback. No auth. |
| `desktop/` | Electron runs the server in-process and opens the UI. Dev mode loads Vite on :5173. Optional CDP port for agents. |
| Agent tooling | `scripts/app.mjs` (start/stop/status) + Playwright CLI for snapshots and screenshots. See AGENTS.md. |
| Tests | None yet. Verification is build + lint + typecheck + Playwright screenshots. |

## In progress

_Nothing in progress._

<!-- Format for an in-progress task:
### <Task title>
- Goal: <one sentence>
- Branch / PR: <name or link>
- Done so far: <bullets>
- Next step: <the very next concrete action>
- Blockers / open questions: <or "none">
-->

## Next up

Ordered by priority. Pick from the top unless the user says otherwise.

1. **Define the first agent feature.** What the UI should do first (e.g. start a `kiro-cli chat`
   session and stream its output) is not decided. Ask the user before building.
2. **Server authentication.** Add a per-launch token required on `/api` and `/ws` before the
   server can spawn processes or touch files.
3. **Content-Security-Policy** for the web UI (removes the Electron security warning).
4. **Test setup.** Pick and add a test runner (e.g. Vitest for web/server) and run it in `npm test`.
5. **Electron install step.** The Electron binary did not download during `npm install` on the
   first machine; it needed `node node_modules/electron/install.js`. Investigate or document.

## Done

- 2026-12-10: Monorepo scaffold: web (shadcn/ui), server, desktop (Electron). PR #1.
- 2026-12-10: Agent environment: `scripts/app.mjs`, Playwright CLI, skill, AGENTS.md. PR #1.
- 2026-12-10: BACKLOG.md and the backlog workflow in AGENTS.md. PR #2.

## Decisions

Record decisions here so they are not re-discussed. Include the reason.

- **Vite, not Next.js**: the desktop app loads static files; no server rendering needed.
- **Electron, not Tauri**: one language (TypeScript) for UI, backend and desktop shell.
- **shadcn/ui with Base UI**, nova preset; uses shadcn's `cn` package instead of clsx + tailwind-merge.
- **npm workspaces** (`web`, `server`, `desktop`); npm is the only package manager installed.
- **Server binds 127.0.0.1 only**; `/ws` rejects non-localhost origins.
- **Playwright CLI (not MCP)** for agents, called as `npx playwright cli`.
- **Dependencies are pinned** to exact versions for new packages.
