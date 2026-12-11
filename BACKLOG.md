# Backlog

The single source of truth for where this project stands. Read it at the start of every
session and update it before you finish (see "Working with the backlog" in AGENTS.md).

Last updated: 2026-12-10

## Project goal

my-code is a UI for coding agents (for example `kiro-cli`). It runs in the browser and as a
desktop app (Electron), sharing one React + shadcn/ui frontend. A local Node backend does the
things a browser cannot: starting agent processes, file access, streaming output.

## Current state

The UI can chat with Kiro CLI or Claude Code over ACP, in a working directory picked at the top, with
model and effort pickers in the prompt bar and a cogwheel for the agent's other
settings (its own labels, e.g. Claude Code's Mode, Fast mode and Agent) in a dialog. Tool permission requests are
answered inside the tool call entries that show each tool with its status and output, and a
running reply can be stopped. Replies render as Markdown, with ```mermaid diagrams and ```html in a sandboxed frame. An empty conversation shows the agent
choice (cards: Kiro CLI, Claude Code; the last one used is preselected, a start failure shows on its
card) with the folder picker below it; the agent is fixed from the first prompt on, and the folder
picker then moves to the top right. A left sidebar lists the sessions started in
MyCode, of all agents and folders, from `~/.my-code/sessions.json`, each with its agent's name; one
can be opened with its history (in its folder, with its agent), or a new one started. A folder change keeps the open session. The git branch of the folder is shown above the
prompt box and can be switched there. A Changes panel on the right lists the files that differ from
the last commit, live while the agent works, with their diffs. A file edit that asks permission shows
its change in context above Allow/Deny.

| Area | State |
|---|---|
| `web/` | Vite + React 19 + Tailwind 4 + shadcn/ui (Base UI, nova preset). One chat page: full-width header with sidebar toggle and the MyCode logo (`components/logo.tsx`, follows the theme) on the left and the working-directory picker (`components/directory-picker.tsx`) on the right; a sliding session sidebar (`components/session-sidebar.tsx`) on its own shade (`--sidebar`, full height) with the theme toggle (`components/theme-switch.tsx`) at its bottom; a scroll area up to the window's right edge with a centred `max-w-3xl` column for the conversation with Markdown replies (`components/markdown.tsx`; Mermaid and sandboxed HTML blocks in `components/rich-blocks.tsx`), tool call entries (`components/tool-call-entry.tsx`, permission buttons inside), auto-scroll while at the bottom, a spinner + shimmer "Thinking…" indicator (`components/thinking-indicator.tsx`), the agent choice in an empty conversation (`components/agent-choice.tsx`), prompt box ("Ask <agent>…") with the model and effort selects (`components/choice-select.tsx`), a cogwheel that opens the other options in a dialog (`components/session-settings.tsx`; `isMainOption` / `describeOption` in `lib/agent.ts`) and a Send/Stop button (`components/prompt-input.tsx`). State in `lib/agent.ts`. |
| `server/` | `startServer()` on 127.0.0.1: `GET /api/health` (public), token-protected `/api/*` (`GET /api/dirs`) and `/ws`. `/ws` = one conversation at a time (new, or opened with `session/load` from the sessions started in MyCode, kept in `session-store.ts` → `~/.my-code/sessions.json`: connector, id, folder, title from the agent's `session_info_update`, last turn): ACP client (`acp-session.ts`, `@agentclientprotocol/sdk`) starts the chosen connector (`connectors.ts`: `kiro-cli acp`, or Claude Code through the `@agentclientprotocol/claude-agent-acp` dependency run with the server's own Node) in the working directory as soon as it is selected (a start failure is an `error` with its `connectorId`), and reports its settings as generic options (every `select` config option, e.g. Kiro CLI V3 and Claude Code; or Kiro V2 modes / models / metadata shown as Agent, Model, Effort), changed with `set_option`; protocol documented in `agent-socket.ts`. Serves `web/dist`. Token in `~/.my-code/token`. |
| `desktop/` | Electron runs the server in-process and opens the UI. Dev mode loads Vite on :5173. Optional CDP port for agents. |
| Agent tooling | `scripts/app.mjs` (start/stop/status) + Playwright CLI for snapshots and screenshots. See AGENTS.md. |
| Tests | `npm test` runs 77 server tests (`node:test`, `server/test/`, including a fake ACP agent). No web tests yet. Also verify with build + lint + typecheck + Playwright screenshots. |

## In progress

### Commit box in the Changes panel (branch `feat/commit-box`)
- Why (user): step 1 of the git work: commit from the panel, files ticked by default, a plain
  message field. Agreed order: commit box, then a History tab (the tab bar appears with it), then
  branches / pull / push. "Changes" and "Source control" as two tabs was rejected: the commit box
  belongs with the file list.
- Done so far: `git.ts` `gitCommit()`: `git add -A -- files` then `git commit --only -m message --
  files` (only the chosen files, new and deleted ones too; other staged work stays staged; works
  before the first commit, checked); files must be listed as changed; hooks run normally and their
  output is the error (nothing is committed), 120 s limit. `/ws` `commit { files, message }` →
  `commit_result { hash, subject }` or `{ error }` (an answer, not an `error` message, which would
  stop a running reply in the UI), then `git` and `changes` again. Web (`changes-panel.tsx`): a
  checkbox per file and a select-all with "N of M selected for commit" (indeterminate), a message
  field (Cmd/Ctrl+Enter commits), "Commit N files", the result below ("Committed 09fc2ac Test
  commit" or the error), disabled with a hint while a reply runs; the form starts afresh after each
  commit. 6 new tests, `npm test` 83/83 (3 runs). Build, lint, typecheck clean.
- Verified in the browser (temp repo with a modified, two deleted, a new and a separately staged
  file): unticking one file gave "Commit 4 files"; HEAD contained exactly those four (deletions
  included), the unticked new file stayed, the message cleared and the note showed the hash; with
  a failing pre-commit hook the hook's output was shown, the message was kept and no commit was
  made; the button was disabled while Kiro waited for approval and enabled after; console 0
  errors. Test sessions deleted.
- "Write message" button (user, before the PR): the agent of the conversation writes the message,
  visibly in the chat. First built as a throwaway session of the same agent (no conversation
  context, only the diff; Claude Code left a session file behind each time); replaced after the
  user's idea of using the real session, which knows what it did. The button sends a normal chat
  message ("Write a git commit message for these changed files: - modified a.txt (+2 -2) …",
  asks for the message in a fenced `commit` block, "Do not commit anything"). The request is
  wrapped in `<my-code-request kind="commit-message" files="N">…</my-code-request>`: the agent gets
  all of it, but the chat (and a replay of the session) shows only "Asked for a commit message
  (N files)" (user's wish; `commitMessageNotice()`), and the sidebar title skips the marker
  (`promptTitle`). The agent's reply with the block stays visible. Once the agent's
  reply holds a complete block (`web/src/lib/commit-message.ts`), it fills the message field:
  text the user typed wins, "Write message" again replaces it, committing clears it, no block
  gives a note to copy it from the chat. No server change (the throwaway-session code is gone; the
  `rawDiff` / `listedEntries` refactor in `git.ts` stays). Price: the exchange stays in the
  conversation and its context. 84 tests.
- Verified with real `kiro-cli`: Kiro changed greet.js and added a test (two Allows), the panel
  opened by itself; "Write message" showed "Writing…" and 2.5 s later the box held "Add name
  parameter to greet" + body, with the request and the reply visible in the chat and no
  permission prompt (the agent used what it knew); typed text stayed while the agent wrote;
  asking again replaced it; the commit had subject and body, the panel said "Committed a1edfae …",
  and a new file started with an empty box; the finder handles a block still being written,
  several blocks, other fences and none; console 0 errors. With the one-line note: the chat showed
  one user bubble and "Asked for a commit message (1 file)", Kiro ran `git diff` (Allow) and the
  box filled; after a reload and reopening the session the replay showed the same note and none of
  the request text; the sidebar title was Kiro's. Test sessions deleted.
- While the agent writes the message (user): the message box is disabled, with the placeholder "The
  agent is writing a message…", instead of a "Wait for the reply to finish." text; the Commit button
  only has that as a tooltip. A normal reply leaves the box usable. Checked with real `kiro-cli`
  (box disabled 0.0-3.3 s, then filled and enabled; no hint text at any time).
- The commit itself is told to the agent (user): the app runs `git commit` outside the session, so
  the next message of that session gets a hidden `<my-code-context>` note in front ("Since your last
  message the user committed with git; the app did it, not you: - a1edfae "subject" (files)"),
  once, only for the session that was open at the commit (compared as objects, not ids), several
  commits in one note; `commitNote()` in `agent-socket.ts`, hidden in replays together with the
  folder note (the web strips several notes now). 85 tests. Verified with real `kiro-cli`: after a
  commit from the panel Kiro, asked without tools, answered with the exact hash (4f68afd); the chat
  showed only what was typed, and the replay of the reopened session showed no note.
- Next step: commit and open a PR.

## Next up

Ordered by priority. Pick from the top unless the user says otherwise.

1. **More integrated git features, the rest** (user). The Changes panel (live changed files and
   diffs), the preview of an edit in the permission request and the commit box are done. Next, in
   this order: (a) a **History tab** next to Changes (the tab bar appears with it): the commits of
   the current branch, click one for its files and diffs, (b) new branch from the branch picker,
   (c) pull/push (small buttons next to Commit), (d) remote branches and a search field in the
   branch list. Ideas: next / previous change buttons and a side-by-side view in the diff, the preview for more of Kiro's file tools (only replace and write
   are known), and `MultiEdit` of Claude Code. Keep using plain `git` via `server/src/git.ts` and
   never force anything without asking.
2. **Syntax highlighting** in Markdown code blocks (e.g. Shiki), possibly lazy-loaded.
3. **Show the model's reasoning** (`agent_thought_chunk`), e.g. a collapsible "Thought for 2 s"
   above the reply. Kiro sends it for some models (seen with `claude-opus-4.6` at max effort).
4. **Background sessions**: keep a session running (and its permission prompts) while another
   is open; today switching is locked while a reply runs and only one agent process runs.
5. **Subagents**: show the work an agent hands to its helper agents (user; a new item next to
   background sessions). First find out how Kiro and Claude Code report them over ACP: Kiro has
   subagent sessions (leads: session relationships on disk, `GetSubagentSessions` /
   `SpawnOrchestratedSession` in the `kiro-cli` binary), Claude Code runs them as tool calls. Then
   show them in the parent's conversation, e.g. nested inside the tool call that started them.
6. **Plans** from `session/update` `plan`.
7. **Codex connector** via `@agentclientprotocol/codex-acp` (verify the package exists on npm
   first), like the Claude Code one.
8. **Local title model** (discussed, left for later): node-llama-cpp + a small Qwen (e.g. Qwen3
   0.6B Q4_K_M) titling sessions of agents that send no `session_info_update`. Weigh the native
   module in Electron, a ~0.5 GB download and RAM against agents' own titles.
9. **Content-Security-Policy** for the web UI (removes the Electron security warning).
10. **Test setup for `web/`.** Pick a runner (e.g. Vitest) and add it to `npm test`.
11. **Bundle size**: the web bundle is 581 kB (187 kB gzip) since react-markdown; Vite warns above
    500 kB. Split if it matters (e.g. lazy-load the Markdown renderer).
12. **Electron install step.** The Electron binary did not download during `npm install` on the
    first machine; it needed `node node_modules/electron/install.js`. Investigate or document.
    On Ubuntu 24.04 (`kernel.apparmor_restrict_unprivileged_userns=1`) Electron aborts unless
    `chrome-sandbox` is root-owned 4755 (undone by `npm ci`) or an AppArmor profile allows `userns`
    for `node_modules/electron/dist/electron`. Both need sudo.
13. **Linux build of the Electron app** (user's choice instead of a PWA; not now, the user is on a
    Mac). Package it (e.g. electron-builder): a `.deb` that sets up the sandbox helper at install
    (one sudo), maybe an AppImage; build on Linux or in CI, since the Claude Code connector brings a
    per-platform Claude binary. Test on Ubuntu 24.04. The "needs sudo" finding in the Electron
    install step is about running Electron from `node_modules`, not a packaged build; nobody has
    tried a packaged one yet.
14. **Desktop: `kiro-cli` on PATH** when the app is started outside a terminal (Finder/Dock
    launches get a minimal PATH), and optionally the native folder picker for the working directory.
15. **`/api/dirs` console noise**: a missing folder while typing logs a 400 in the browser console,
    which agents may read as an error. Decide whether to keep 400.
16. **Trust patterns** for Kiro permission requests (`_meta.trustOptions`, e.g. "always allow `echo *`").
17. **Other Kiro V3 config options**: `autopilot` (on by default; Kiro still asked before shell
    commands in tests), `memoryReflection`, ... Decide which to show.
18. **Delete / rename sessions** in the sidebar (V3 offers `session/delete`; titles come from Kiro).
19. **Fewer empty Kiro sessions**: every page load and folder change runs `session/new`, which Kiro
    saves as "New Session" (hidden in the sidebar, but they pile up in Kiro's list). E.g. start the
    session only on the first prompt, or reuse the empty one.
20. **Long session list**: collapsible folder groups, and hide (or mark) sessions whose folder
    no longer exists (opening them is an error).
21. **Real session move for Kiro** (instead of the note): rewrite the workspace root in Kiro's
    `session.json` and the saved context in `messages.jsonl` with the process stopped, or use
    `session/fork` + delete once Kiro answers it. Kiro-specific, private format; check it first.
22. **Show a lost connection**: since the "Backend: connected" text is gone, nothing shows when
    the WebSocket closes; e.g. a small "Disconnected" note only then.
23. Later: offer agents from the ACP Registry
    (`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`).

## Done

- 2026-12-10: Agent choice in the empty conversation (cards; last agent remembered; start error on its card; not in the prompt bar any more; placeholder "Ask <agent>…"; agent logos on the cards and in the sidebar, `components/agent-icon.tsx` from the shadcn `@svgl` registry; the folder picker sits under the cards in a new conversation and moves to the header once it starts); own session store `~/.my-code/sessions.json` (replaces `session-folders.json`): sidebar lists MyCode sessions of all agents with the agent's name, titles from the agents' events, no agent started to draw it; "not installed" start message. 60 tests; verified with Playwright and the real Claude Code (prompt, title "Pong", new session, reopen, reload). PR #27.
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
- 2026-12-10: Session sidebar: Kiro CLI V3 saved sessions of the folder (`session/list`), open with history (`session/load`), New session; slides in/out; narrow windows fixed (column `min-w-0`, pickers wrap). 51 tests; verified with real `kiro-cli` 3.10.1 in the browser. PR #15.
- 2026-12-10: Pointer cursor on everything clickable (buttons, pickers and their options, tool call headers), not on disabled controls. Checked computed cursors in the browser. PR #16.
- 2026-12-10: Render ```mermaid (lazy-loaded Mermaid 12.4.1, strict) and ```html (sandboxed iframe, no network) blocks in replies, with Show code. Verified with real `kiro-cli`: diagram light/dark, HTML script cannot reach the app, storage or backend. PR #18.
- 2026-12-10: The chat scrolls with the mouse anywhere right of the sidebar; its scroll area reaches the window's right edge, the conversation and prompt stay a centred column. Measured in the browser with real `kiro-cli`. PR #19.
- 2026-12-10: A folder change keeps the open session (reopened there, folder remembered in `~/.my-code/session-folders.json`); the sidebar lists sessions of all folders grouped by folder; opening one switches to its folder. 52 tests; verified with real `kiro-cli`. PR #20.
- 2026-12-10: After a folder change the first prompt tells the agent the new workspace root (hidden note, stripped from replays); Kiro then names the new folder. Verified with real `kiro-cli`. PR #21.
- 2026-12-10: Git branch above the prompt box (short hash when detached, hidden outside a repo), updated after each turn and folder change; click it to `git switch` to a local branch (git's refusal shown). 58 tests; verified in the browser with real `kiro-cli`. PR #22.
- 2026-12-10: Header: "Backend: connected" removed, working-directory picker moved to the top right (long paths cut off, no overlap with the title). Checked at 1400 / 600 / 400 px. PR #23.
- 2026-12-10: MyCode logo (user's design): header logo and tab icon follow light/dark, Electron window/dock icon by OS theme, title "MyCode". Verified in the browser (both themes, favicon in both colour schemes); Electron icon not checked (Electron does not start on this Ubuntu 24.04 machine without sudo). PR #24.
- 2026-12-10: Claude Code connector via `@agentclientprotocol/claude-agent-acp` 0.117.0 (pinned server dependency, bundles the Claude CLI); connectors can set `env`. 59 tests; verified in the browser with the real adapter: modes/models/effort pickers, saved sessions listed and reopened, shell tool call, write with permission ("Yes"), Stop then next prompt. PR #25.
- 2026-12-10: Pickers from the agent's own config options: every `select` option, in the agent's order and with its labels; model and effort in the prompt bar, the rest (Mode, Fast mode, Claude Code's Agent for custom agents) behind a cogwheel in a dialog (user's choice; the cogwheel turns 90° on hover and back); a settings change shows at once and no longer locks the page; fix: picking a value in a dropdown or the dialog no longer moves focus to the Connector picker (input-group addon click handler); `/ws` `set_option` replaces `set_agent`/`set_model`/`set_effort`; values carried over by option id. Fix: a folder change while no session runs (connector failed) no longer locks the pickers. 60 tests; verified in the browser with real Claude Code (custom agent answered in character, mode kept across a folder change, light/dark; dialog checked on a production build, since a dev server started before new files were added did not generate their Tailwind classes). PR #26.
- 2026-12-11: Fix: a new conversation with Kiro skipped the agent cards (Kiro V3's own "Fetching your cloud config" tool call after `session/new` became a chat entry). Tool calls are forwarded only during a prompt or a replay; Kiro's `fetch_cloud_config` is also hidden in replays. 61 tests; verified with real `kiro-cli` and Claude Code. PR #28.
- 2026-12-11: Theme toggle (one icon button, light/dark) at the bottom of the sessions panel, and the panel has its own shade (full window height, slides with the panel; light shade darkened so it shows). Verified in the browser in both themes. PR #30.
- 2026-12-11: Changes panel: the files that differ from the last commit, live while the agent works (after each finished tool call, every 1.5 s during a reply), with the diff of the selected file (whole file as context, scrolled to the first change); "N changed" button next to the branch; opens by itself the first time the agent changes files in a conversation; resizable and remembered; 24 px gap between the sessions panel and the chat. 67 tests; verified with real `kiro-cli` (changes appeared mid-reply). PR #32.
- 2026-12-11: Review before accepting: a file edit that asks permission shows its change as a diff (3 lines of context, "Show whole file") above Allow/Deny, computed from the tool's parameters and the file on disk (Kiro V3 and Claude Code in Manual mode; nothing is written). 77 tests; verified with real `kiro-cli` in the browser and Claude Code over `/ws`. PR #33.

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
- **Settings come from the agent's config options** (user's choice): every `select` option, in
  the agent's order, labelled with the agent's own name, changed with `session/set_config_option`.
  **Model and effort (`thought_level`) in the prompt bar, all other options behind a cogwheel in a
  dialog** (user's choice; also Kiro's agent picker). Elsewhere (message header, cogwheel tooltip)
  non-model/effort values show as "Name: value" ("Mode: Auto"), because a bare "Auto" or "Off" was
  unclear. Non-select options (e.g. boolean, needs a client capability) are not shown. **Kiro CLI
  V2 fallback**: modes (`session/set_mode`), unstable `models` (`session/set_model`, by name) and
  Kiro's effort extension (`_kiro.dev/metadata` + `/effort`) become the options "mode" (named
  Agent), "model" and "effort". Values are checked server-side because Kiro accepts unknown ids.
- **Folder change / new session keeps the option values** where the new session offers the same
  option id and value; options without model/effort category first (an agent brings its own
  model), then model, then effort.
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
  CLI V3 only, user's choice), from all folders grouped by folder (user's choice), one open at a
  time. Kiro's empty sessions (title "New Session") are hidden except the open one. **A folder
  change keeps the open session** (reopened there with `session/load`); since Kiro keeps the
  original folder, my-code remembers moved sessions in `~/.my-code/session-folders.json`.
- **Only tool calls of a prompt or a replay are shown**: Kiro V3 runs housekeeping tools on its
  own (`fetch_cloud_config` right after `session/new`, also saved in the history), which made a
  new conversation look started. Kiro's internal tool ids are listed in `KIRO_INTERNAL_TOOLS`
  (`acp-session.ts`) and hidden in replays too.
- **Moved sessions get a note, not a rewrite** (user's choice): Kiro keeps "The workspace root is:
  <old>" in the saved session context and offers no way to change it (`session/fork` never
  answers in 3.10.1; `/workspace` is not an ACP command). So the first prompt after a move starts
  with a `<my-code-context>` note naming the new folder; the UI hides it in replays. Rewriting
  Kiro's private files (`session.json` + `messages.jsonl`) was considered and left for later.
  The sidebar starts open from 1024 px and slides (200 ms, none with reduced motion).
- **Clickable elements get the pointer cursor** (user's preference; Tailwind 4 defaults buttons to
  the arrow): one base rule in `index.css` for `button`, `[role=button|combobox|option]` and
  `summary`, except disabled ones. Utility classes such as `cursor-default` override it.
- **Agent HTML only in a sandboxed iframe** (`sandbox="allow-scripts"`, no `allow-same-origin`)
  with a CSP in the document that allows inline scripts/styles and data: images/fonts only: it
  cannot reach the app, the token, storage or the backend, and cannot load or send anything
  (so no CDN libraries such as Chart.js; agents use inline CSS/JS/SVG). Markdown itself still
  renders no raw HTML. **Mermaid** with `securityLevel: "strict"`, loaded on first use.
- **Logo is one colour (`currentColor`) with the `</>` cut out of the bubble** (evenodd), not the
  two-colour SVGs: the header logo and the SVG favicon then work on any background, and follow the
  theme / `prefers-color-scheme`. Source files stay in `~/logos/mycode/final` (user's).
- **Name "MyCode" in the UI** (title, header, window, README heading); package names, folders,
  `~/.my-code` and storage keys stay `my-code`.
- **Claude Code through the official ACP adapter as a pinned npm dependency**, not `npx` (no
  download at run time, fixed version) and not the user's own `claude` (the adapter bundles a
  Claude CLI it is tested with, ~290 MB in `node_modules`; `CLAUDE_CODE_EXECUTABLE` could point it
  at another one). It runs with `process.execPath` + `ELECTRON_RUN_AS_NODE=1`, so it needs no
  `node` on the PATH, also in Electron. The adapter needs Node >= 22.
- **Option changes do not lock the UI**: the picker shows the new value at once; the server's
  "session" answer (sent also after an error) brings the real state. Only session starts (connector,
  folder, new/open session) lock the page, because they replace the session.
- **`ui/input-group.tsx` addon click handler changed** (shadcn code): it ignores clicks bubbling
  from portals (select popups, dialogs) and focuses the group's control, not the first `<input>`
  (a Select's hidden input). Keep this when updating the component from shadcn.

- **Own session store, not the agents' lists** (user's choice): `~/.my-code/sessions.json` holds
  the sessions started in MyCode (connectorId, sessionId, cwd, title, updatedAt) and is the
  sidebar's only source, so no agent process starts to draw it. Titles come from the agents'
  `session_info_update` (Claude Code generates them with a small model and updates them), stored
  when they arrive; messages and history stay with the agent. Sessions started outside MyCode are
  not listed; MyCode sessions from before the store are not listed either (sidebar started empty).
  A local title model (node-llama-cpp + small Qwen) was discussed and left for later.
- **The agent is chosen per conversation** (user's choice): in the empty conversation, not in the
  prompt bar; fixed after the first message.
- **Priorities (user, 2026-12-11)**: what makes the product usable, in this order: more integrated
  git features, syntax highlighting, showing the model's reasoning, background sessions, subagents;
  then Plans and the rest of "Next up" in their old order.
- **Changes panel = all uncommitted changes of the repo** (user's choice, including the user's own),
  from `git status` against HEAD, refreshed after each finished tool call and every 1.5 s during a
  reply; the diff shows the whole file as context. It opens by itself the first time the agent
  changes files in a conversation (windows from 1280 px) and then stays as the user left it. Its
  width is dragged and remembered (the first time about 45% of the window). `get_diff` and
  `refresh_changes` bypass the message queue, and a failed diff is part of the answer, not an
  `error` message (that one stops a running reply in the UI).
- **The change of an edit is computed by the server, not taken from the agent's diff**: the agent's
  diff is empty (Kiro V3) or only a few lines (Claude Code) when it asks. The server applies the
  parameters of the edit to the file on disk (Kiro `path`/`oldStr`/`newStr`/`replace_all`/`text`,
  Claude `file_path`/`old_string`/`new_string`/`replace_all`/`content`) and diffs the result with
  `git diff --no-index`; it never writes. Claude's Auto and Accept edits modes do not ask, so the
  Changes panel is the review there.
