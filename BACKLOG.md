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
| `server/` | `startServer()` on 127.0.0.1: `GET /api/health` (public), token-protected `/api/*` and WebSocket `/ws` (echoes messages), serves `web/dist` with SPA fallback. Token in `~/.my-code/token`. |
| `desktop/` | Electron runs the server in-process and opens the UI. Dev mode loads Vite on :5173. Optional CDP port for agents. |
| Agent tooling | `scripts/app.mjs` (start/stop/status) + Playwright CLI for snapshots and screenshots. See AGENTS.md. |
| Tests | `npm test` runs server tests (`node:test`, `server/test/`). No web tests yet. Also verify with build + lint + typecheck + Playwright screenshots. |

## In progress

_Nothing in progress._

## Next up

Ordered by priority. Pick from the top unless the user says otherwise.

First feature: an **ACP client** in `server/` so the UI can drive any ACP agent (see Decisions).

1. **ACP client in `server/`** using `@agentclientprotocol/sdk` (protocol v1). Connectors are
   config entries (`{ id, command, args }`); first connector: `kiro-cli acp` (installed, native ACP).
   Handle `initialize`, `session/new`, `session/prompt`, `session/update`,
   `session/request_permission`, `session/cancel`. Do not advertise `fs/*` or `terminal/*` at first.
2. **UI ↔ server messages over `/ws`**: start session, send prompt, stream updates, answer
   permission requests, cancel.
3. **Minimal chat view in `web/`**, verified with Playwright screenshots.
4. **Claude Code and Codex connectors** via `@agentclientprotocol/claude-agent-acp` and
   `@agentclientprotocol/codex-acp` (verify the Codex package exists on npm first).
5. **Content-Security-Policy** for the web UI (removes the Electron security warning).
6. **Test setup for `web/`.** Pick a runner (e.g. Vitest) and add it to `npm test`.
7. **Electron install step.** The Electron binary did not download during `npm install` on the
   first machine; it needed `node node_modules/electron/install.js`. Investigate or document.
8. Later: offer agents from the ACP Registry
   (`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`).

## Done

- 2026-12-10: Monorepo scaffold: web (shadcn/ui), server, desktop (Electron). PR #1.
- 2026-12-10: Agent environment: `scripts/app.mjs`, Playwright CLI, skill, AGENTS.md. PR #1.
- 2026-12-10: BACKLOG.md and the backlog workflow in AGENTS.md. PR #2.
- 2026-12-10: Server auth: token on `/api/*` and `/ws`, `npm test` (10 tests). Verified in web, `npm start`, desktop dev and built desktop. PR #3.

## Decisions

Record decisions here so they are not re-discussed. Include the reason.

- **Vite, not Next.js**: the desktop app loads static files; no server rendering needed.
- **Electron, not Tauri**: one language (TypeScript) for UI, backend and desktop shell.
- **shadcn/ui with Base UI**, nova preset; uses shadcn's `cn` package instead of clsx + tailwind-merge.
- **npm workspaces** (`web`, `server`, `desktop`); npm is the only package manager installed.
- **Server binds 127.0.0.1 only**; `/ws` rejects non-localhost origins.
- **Playwright CLI (not MCP)** for agents, called as `npx playwright cli`.
- **Dependencies are pinned** to exact versions for new packages.
- **ACP (Agent Client Protocol) for all agent connectors**: one client works with every ACP agent;
  agents without native ACP (Claude Code, Codex) use the official adapter packages, so connectors
  differ only in the command that is started.
- **ACP client runs in `server/`, not the browser**: local agents are child processes speaking
  JSON-RPC over stdio, which a browser cannot do. The UI talks to the server over `/ws`.
- **Use `@agentclientprotocol/sdk`**: the official TypeScript SDK. The `@zed-industries/*`
  packages are its old, deprecated names.
- **Target ACP protocol v1** (stable); v2 is a preview.
- **Server auth before any process spawning**: the token must exist before the server can run
  agents, so other local web pages or programs cannot use it to run commands.
- **Token design**: one token in `~/.my-code/token` (0600), stable across restarts so dev hot
  reload and the agent tooling keep working; delete the file to rotate. Passed to the UI as a URL
  fragment (`#token=`, never sent in HTTP requests), stored in localStorage. `/api/*` uses
  `Authorization: Bearer`; `/ws` uses `?token=` because browsers cannot set WebSocket headers.
  `/api/health` stays public for readiness checks.
- **Server tests use `node:test`** against the compiled `dist/` (no extra test dependency).
