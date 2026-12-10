# Backlog

The single source of truth for where this project stands. Read it at the start of every
session and update it before you finish (see "Working with the backlog" in AGENTS.md).

Last updated: 2026-12-10

## Project goal

my-code is a UI for coding agents (for example `kiro-cli`). It runs in the browser and as a
desktop app (Electron), sharing one React + shadcn/ui frontend. A local Node backend does the
things a browser cannot: starting agent processes, file access, streaming output.

## Current state

The UI can chat with Kiro CLI over ACP, in a working directory picked at the top, with
connector, agent, model and effort pickers in the prompt bar. Tool permission requests are
answered inside the tool call entries that show each tool with its status and output, and a
running reply can be stopped. Replies render as Markdown. A left sidebar lists the agent's saved
sessions in the folder (Kiro CLI V3); one can be opened with its history, or a new one started.

| Area | State |
|---|---|
| `web/` | Vite + React 19 + Tailwind 4 + shadcn/ui (Base UI, nova preset). One chat page: full-width header with sidebar toggle and working-directory picker (`components/directory-picker.tsx`); a sliding session sidebar (`components/session-sidebar.tsx`); a centred `max-w-3xl` column with the conversation with Markdown replies (`components/markdown.tsx`), tool call entries (`components/tool-call-entry.tsx`, permission buttons inside), auto-scroll while at the bottom, a spinner + shimmer "Thinking…" indicator (`components/thinking-indicator.tsx`), prompt box with connector, agent, model and effort selects and a Send/Stop button (`components/prompt-input.tsx`). State in `lib/agent.ts`. |
| `server/` | `startServer()` on 127.0.0.1: `GET /api/health` (public), token-protected `/api/*` (`GET /api/dirs`) and `/ws`. `/ws` = one conversation at a time (new, or opened from the agent's saved sessions with `session/list` + `session/load`): ACP client (`acp-session.ts`, `@agentclientprotocol/sdk`) starts the chosen connector (`connectors.ts`, only `kiro-cli acp`) in the working directory as soon as it is selected, and reports its agents, models and effort levels (standard ACP config options, e.g. Kiro CLI V3; or V2 modes / models / Kiro metadata); protocol documented in `agent-socket.ts`. Serves `web/dist`. Token in `~/.my-code/token`. |
| `desktop/` | Electron runs the server in-process and opens the UI. Dev mode loads Vite on :5173. Optional CDP port for agents. |
| Agent tooling | `scripts/app.mjs` (start/stop/status) + Playwright CLI for snapshots and screenshots. See AGENTS.md. |
| Tests | `npm test` runs 51 server tests (`node:test`, `server/test/`, including a fake ACP agent). No web tests yet. Also verify with build + lint + typecheck + Playwright screenshots. |

## In progress

### Session sidebar (branch `feat/session-sidebar`)
- Goal: a left sidebar with the agent's saved sessions in the current folder; open one to see
  its history and continue it, or start a new one. Kiro CLI V3 only (user's choice).
- Probed (kiro-cli 3.10.1): V3 `initialize` offers `loadSession` and `sessionCapabilities`
  list/close/delete/fork; V2 only `loadSession` (`session/list` = Method not found).
  `session/list {cwd}` returns `{sessionId, cwd, title, updatedAt}`, all in one page. Every
  `session/new` is saved, titled "New Session" until the first prompt. `session/load` (~0.5 s)
  replays `user_message_chunk`, `tool_call`/`tool_call_update`, `agent_message_chunk` before
  answering with `modes` + `configOptions`. Live titles come in `session_info_update.title`.
- Done so far: server `AgentSession.start(..., openId)` (`session/load`), `listSessions()`,
  `user_text` / `title` events; `/ws` `new_session`, `open_session`, `sessions`,
  `conversation`, `user_text`, `sessionId` in `session`. Web: `components/session-sidebar.tsx`
  (New session, grouped Today / Yesterday / Previous 7 days / Older), toggle in the header (open
  by default from 1024 px; slides in/out in 200 ms, none with reduced motion, inert when
  closed), replayed messages without "To …". Fake agent `--v3` saves sessions;
  2 new tests, `npm test` 51/51 (4 runs). Build, lint, typecheck clean.
- Verified with real `kiro-cli` 3.10.1 (browser, :3099): prompt → sidebar entry renamed to
  Kiro's title; New session → second entry; opening the first replays prompt, Read File tool
  call and reply, and a follow-up prompt remembers it; folder change shows that folder's list
  and back; narrow window starts collapsed; dark mode; console 0 errors.
- Animation measured in the browser: width 240 → 76 → 26 → 0 px at 0 / 60 / 120 / 260 ms while
  the list slides left and the conversation column follows; reverse on open.
- Narrow windows: the conversation column has `min-w-0` (a long code line kept it 768 px wide and
  pushed it out of view when the sidebar opened) and the prompt pickers wrap. Measured at 600,
  700 and 900 px with the sidebar open: nothing wider than the window; the code block scrolls.
- Next step: commit and open a PR.

## Next up

Ordered by priority. Pick from the top unless the user says otherwise.

1. **Plans** from `session/update` `plan`.
2. **Syntax highlighting** in Markdown code blocks (e.g. Shiki), possibly lazy-loaded.
3. **Show the model's reasoning** (`agent_thought_chunk`), e.g. a collapsible "Thought for 2 s"
   above the reply. Kiro sends it for some models (seen with `claude-opus-4.6` at max effort).
4. **Claude Code and Codex connectors** via `@agentclientprotocol/claude-agent-acp` and
   `@agentclientprotocol/codex-acp` (verify the Codex package exists on npm first).
5. **Content-Security-Policy** for the web UI (removes the Electron security warning).
6. **Test setup for `web/`.** Pick a runner (e.g. Vitest) and add it to `npm test`.
7. **Bundle size**: the web bundle is 581 kB (187 kB gzip) since react-markdown; Vite warns above
   500 kB. Split if it matters (e.g. lazy-load the Markdown renderer).
8. **Electron install step.** The Electron binary did not download during `npm install` on the
   first machine; it needed `node node_modules/electron/install.js`. Investigate or document.
9. **Desktop: `kiro-cli` on PATH** when the app is started outside a terminal (Finder/Dock
   launches get a minimal PATH), and optionally the native folder picker for the working directory.
10. **`/api/dirs` console noise**: a missing folder while typing logs a 400 in the browser console,
   which agents may read as an error. Decide whether to keep 400.
11. **Trust patterns** for Kiro permission requests (`_meta.trustOptions`, e.g. "always allow `echo *`").
12. **Other Kiro V3 config options**: `autopilot` (on by default; Kiro still asked before shell
   commands in tests), `memoryReflection`, ... Decide which to show.
13. **Background sessions**: keep a session running (and its permission prompts) while another
    is open; today switching is locked while a reply runs and only one agent process runs.
14. **Delete / rename sessions** in the sidebar (V3 offers `session/delete`; titles come from Kiro).
15. **Fewer empty Kiro sessions**: every page load and folder change runs `session/new`, which Kiro
    saves as "New Session" (hidden in the sidebar, but they pile up in Kiro's list). E.g. start the
    session only on the first prompt, or reuse the empty one.
16. Later: offer agents from the ACP Registry
   (`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`).

## Done

- 2026-12-10: Monorepo scaffold: web (shadcn/ui), server, desktop (Electron). PR #1.
- 2026-12-10: Agent environment: `scripts/app.mjs`, Playwright CLI, skill, AGENTS.md. PR #1.
- 2026-12-10: BACKLOG.md and the backlog workflow in AGENTS.md. PR #2.
- 2026-12-10: Server auth: token on `/api/*` and `/ws`, `npm test` (10 tests). Verified in web, `npm start`, desktop dev and built desktop. PR #3.
- 2026-12-10: Kiro CLI connector (ACP client in `server/`), prompt input with connector dropdown, working-directory picker. 21 tests; verified with Playwright against real `kiro-cli`. PR #4.
- 2026-12-10: Agent, model and effort pickers next to the connector picker (agents = ACP modes, models = ACP `models`, effort = Kiro v2 extension). 30 tests; verified with Playwright against real `kiro-cli`. PR #5.
- 2026-12-10: Permission prompts: cards in the chat with the agent's options instead of declining; auto-scroll. 33 tests; verified with real `kiro-cli` (allow, reject, file write, always). PR #6.
- 2026-12-10: BACKLOG: thinking animation, tool calls, Markdown and plans as separate items. PR #7.
- 2026-12-10: Stop button (`session/cancel`), "Stopped." notice, prompt box stays enabled while running. 36 tests; verified with real `kiro-cli` (long reply, during a permission card, prompt right after). PR #8.
- 2026-12-10: Animated thinking indicator (shadcn Spinner + shimmer); reasoning display added to "Next up". Verified with real `kiro-cli` in light and dark mode. PR #9.
- 2026-12-10: Tool calls in the conversation (status, output, diffs, permission buttons inside). 44 tests; verified with real `kiro-cli` (read, shell, edit, exit 1, denied). PR #10.
- 2026-12-10: Markdown in agent replies (react-markdown + remark-gfm; raw HTML stays text). Verified with real `kiro-cli` incl. safety check. PR #11.
- 2026-12-10: Scrollbars follow the theme (no white tracks in dark mode), thin. Verified with visible scrollbars in light and dark. PR #12.
- 2026-12-10: Kiro CLI V3 support (config options for agent/model/effort; V3 tool call output, diffs, paths); V2 still works. 49 tests; verified with real `kiro-cli` 3.10.1 in the browser and with both engines on the server. PR #13.
- 2026-12-10: Full-width header on wide windows; conversation and prompt stay a centred 768 px column. Verified at 1920, 2560 and 800 px. PR #14.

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
- **One WebSocket = one conversation**: the ACP session is reused across prompts and replaced
  when the connector or working directory changes (an ACP session's `cwd` is fixed at
  `session/new`). Agents start in `$INIT_CWD` (where `npm` was run) until the user picks a folder.
- **Decline all permission requests until the UI can ask**: safer than auto-allowing; the user
  sees a notice. No `fs/*` or `terminal/*` client capabilities are advertised yet.
- **Folder picker is served by the backend** (`GET /api/dirs`), not a browser/native dialog, so it
  works the same in the browser and in Electron and returns absolute paths.
- **Session starts when a connector is selected** (not on the first prompt), so agents, models and
  effort levels are known up front. `/ws` messages are handled one at a time, in order.
- **Standard ACP config options first** (categories `mode`, `model`, `thought_level`, set with
  `session/set_config_option`; Kiro CLI V3, the `kiro-cli acp` default since 3.x). **Otherwise
  (Kiro CLI V2): agents = ACP modes, models = ACP `models` (unstable feature, `session/set_model`
  called by name), effort = Kiro v2 extension** (`_kiro.dev/metadata` + `/effort` via
  `_kiro.dev/commands/execute`). A picker is hidden when the connector/model offers no list.
  Model ids are validated server-side because Kiro accepts unknown ids.
- **Folder change keeps connector, agent, model and effort** in the new session.
- **Agent switch that changes the model clears the effort levels** until Kiro reports them (it
  sends no metadata after `session/set_mode`), rather than showing the old model's levels.
- **Permission answers bypass the in-order `/ws` queue**: the prompt that asked is still running,
  so queueing the answer would deadlock. Only option ids the agent offered are passed on; anything
  else, or a closed tab, is `cancelled`. Kiro's `_meta.trustOptions` (command patterns) are not
  shown; "Always" uses Kiro's own `allow_always`.
- **Stop = ACP `session/cancel`**, handled outside the queue like permission answers; open
  permission requests are answered `cancelled`. The next prompt waits until 500 ms after a cancel
  because Kiro mis-answers a prompt sent right after a cancelled turn.
- **Prompt box stays enabled while a reply runs** (typing yes, sending no), so the Stop button is
  not dimmed by InputGroup's disabled style.
- **Thinking indicator uses shadcn's `Spinner` + `shimmer`** (no extra dependency); both stop with
  `prefers-reduced-motion`.
- **Tool calls: the server sends the whole state on every change** (`tool_call`), built by
  `summarizeToolCall` from standard ACP `content` plus Kiro's `rawOutput` (exit status, read/edit
  output); output capped at 20 000 chars. A Kiro command with a non-zero exit code is shown as
  "Exit N" (Kiro reports it as `completed`). Permission requests are shown inside their tool call.
- **Markdown with `react-markdown` + `remark-gfm`** (not Streamdown): no raw HTML is rendered and
  unsafe URLs are dropped, so agent text cannot inject markup; element styles via Tailwind classes
  in `components/markdown.tsx`, no typography plugin.
- **Scrollbars follow the theme** (`color-scheme` on `:root` / `.dark`, thin with a `--border` thumb,
  in `index.css`). Headless Playwright hides scrollbars (`--hide-scrollbars`); to check them, launch
  Chromium with `ignoreDefaultArgs: ["--hide-scrollbars"]`.
- **Session sidebar = the agent's own saved sessions** (ACP `session/list` / `session/load`, Kiro
  CLI V3 only, user's choice), for the current folder, one open at a time. Kiro's empty sessions
  (title "New Session") are hidden except the open one. A folder change clears the conversation.
  The sidebar starts open from 1024 px and slides (200 ms, none with reduced motion).
