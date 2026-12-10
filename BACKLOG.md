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

### Server authentication
- Goal: require a secret token on `/api/*` and `/ws` before the server can spawn agents (step 1 of
  the ACP plan in "Next up").
- Branch / PR: `feat/server-auth`
- Plan: token stored in `~/.my-code/token` (mode 0600, stable across restarts); UI receives it via
  `#token=...` in the URL and keeps it in localStorage; `/api/*` needs `Authorization: Bearer`,
  `/ws` needs `?token=`; `/api/health` stays public for readiness checks.
- Done so far: backlog updated with the ACP plan; `server/` token (`src/token.ts`, checks in
  `src/index.ts`, link printed by `src/main.ts`); `npm test` with 10 passing `node:test` tests;
  token wired into `desktop/src/main.ts`, `web/src/lib/api.ts` (+ "no token" state in `App.tsx`)
  and `scripts/app.mjs` (prints the url with the token); AGENTS.md and README updated.
- Verified: build, lint, typecheck, `npm test` pass. Web mode: without token the UI shows
  "no token"; with the link it shows "connected" and strips the token from the URL; reload keeps
  it connected. Via the Vite proxy `/api/x` gives 401 without and 404 with the token;
  `/api/health` gives 200. Rotation (delete token file, restart): old tab shows "offline", new link
  connects (fixed: pasting a new link into an open tab now reloads to apply it). `npm start` prints
  the `Open ...#token=` link and the UI connects. Desktop dev mode and built `npm run desktop`
  (random port) show "connected". Token file mode is 0600.
- Next step: commit and open a PR, then move this to "Done".
- Blockers / open questions: none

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

First feature: an **ACP client** in `server/` so the UI can drive any ACP agent (see Decisions).

1. **Server authentication** (in progress, see above).
2. **ACP client in `server/`** using `@agentclientprotocol/sdk` (protocol v1). Connectors are
   config entries (`{ id, command, args }`); first connector: `kiro-cli acp` (installed, native ACP).
   Handle `initialize`, `session/new`, `session/prompt`, `session/update`,
   `session/request_permission`, `session/cancel`. Do not advertise `fs/*` or `terminal/*` at first.
3. **UI ↔ server messages over `/ws`**: start session, send prompt, stream updates, answer
   permission requests, cancel.
4. **Minimal chat view in `web/`**, verified with Playwright screenshots.
5. **Claude Code and Codex connectors** via `@agentclientprotocol/claude-agent-acp` and
   `@agentclientprotocol/codex-acp` (verify the Codex package exists on npm first).
6. **Content-Security-Policy** for the web UI (removes the Electron security warning).
7. **Test setup for `web/`.** Pick a runner (e.g. Vitest) and add it to `npm test`.
8. **Electron install step.** The Electron binary did not download during `npm install` on the
   first machine; it needed `node node_modules/electron/install.js`. Investigate or document.
9. Later: offer agents from the ACP Registry
   (`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`).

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
