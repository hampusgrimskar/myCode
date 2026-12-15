# Backlog

The single source of truth for where this project stands. Read it at the start of every
session and update it before you finish (see "Working with the backlog" in AGENTS.md).

Last updated: 2026-12-15

## Project goal

my-code is a UI for coding agents (for example `kiro-cli`). It runs in the browser and as a
desktop app (Electron), sharing one React + shadcn/ui frontend. A local Node backend does the
things a browser cannot: starting agent processes, file access, streaming output.

## Current state

The UI can chat with Kiro CLI or Claude Code over ACP, in a working directory picked at the top, with
model and effort pickers in the prompt bar and a cogwheel for the agent's other
settings (its own labels, e.g. Claude Code's Mode, Fast mode and Agent) in a dialog. Tool permission requests are
answered inside the tool call entries that show each tool with its status and output, and a
running reply can be stopped. Replies render as Markdown with syntax-highlighted code (the model's reasoning, when it sends one, folded above), ```mermaid diagrams and ```html in a sandboxed frame; diffs are highlighted too. An empty conversation shows the agent
choice (cards: Kiro CLI, Claude Code; the last one used is preselected, a start failure shows on its
card) with the folder picker below it; the agent is fixed from the first prompt on, and the folder
picker then moves to the top right. A left sidebar lists the sessions started in
MyCode, of all agents and folders, from `~/.my-code/sessions.json`, each with its agent's name; one
can be opened with its history (in its folder, with its agent), or a new one started. A folder change keeps the open session. A session left while it replies or waits for an answer works on in the background (spinner / amber dot in the sidebar) and can be opened again mid-reply. Subagents the agent starts show as cards in the conversation, their work in the right panel. The git branch of the folder is shown above the
prompt box and can be switched there, or a new one created; pull and push buttons with ahead/behind counts sit at the right end of that row. A Changes panel on the right lists the files that differ from
the last commit, live while the agent works, with their diffs; a History tab next to it shows the commit graph (all branches or the current one, with labels) and the files and diffs of a commit, and a Stash tab the stashes (apply / pop / drop); the commit box has a Stash button. A bar at the right edge opens the Git panel or a Terminal (a real shell, always dark) in the same place. A file edit that asks permission shows
its change in context above Allow/Deny. The Changes panel also has a commit box (tick files, message, Commit; "Write message" asks the agent in the chat). The prompt box has a `/` command menu, `@file` completion, image paste / drop / pick, and queues a message sent during a reply; the agent's plan opens from the row above it, the context % sits by the model picker with details (and Claude's plan limits) in the settings dialog. Sessions can be searched, renamed (from the header breadcrumb) and deleted, and forked from any turn (a fork icon under the turn); notifications tell when a reply is done or needs an answer. `npm run package` builds the installable app (AppImage / .deb, .dmg on macOS).

| Area | State |
|---|---|
| `web/` | Vite + React 19 + Tailwind 4 + shadcn/ui (Base UI, nova preset). One chat page: full-width header with sidebar toggle and the MyCode logo (`components/logo.tsx`, follows the theme) on the left and the working-directory picker (`components/directory-picker.tsx`) on the right; a sliding session sidebar (`components/session-sidebar.tsx`) on its own shade (`--sidebar`, full height) with a cogwheel at its bottom left that opens the app settings (`components/app-settings.tsx`: General = theme and notifications, Models = star favourite models per agent from `~/.my-code/models.json`, Auto-approve); a scroll area up to the window's right edge with a centred `max-w-3xl` column for the conversation with Markdown replies (`components/markdown.tsx`; Mermaid and sandboxed HTML blocks in `components/rich-blocks.tsx`), tool call entries (`components/tool-call-entry.tsx`, permission buttons inside), auto-scroll while at the bottom, a spinner + shimmer "Thinking…" indicator (`components/thinking-indicator.tsx`), the agent choice in an empty conversation (`components/agent-choice.tsx`), prompt box ("Ask <agent>…") with the model and effort selects (`components/choice-select.tsx`), a cogwheel that opens the other options in a dialog (`components/session-settings.tsx`; `isMainOption` / `describeOption` in `lib/agent.ts`) and a Send/Stop button (`components/prompt-input.tsx`). State in `lib/agent.ts`. |
| `server/` | `startServer()` on 127.0.0.1: `GET /api/health` (public), token-protected `/api/*` (`GET /api/dirs`) and `/ws`. `/ws` = one conversation at a time (new, or opened with `session/load` from the sessions started in MyCode, kept in `session-store.ts` → `~/.my-code/sessions.json`: connector, id, folder, title from the agent's `session_info_update`, last turn): ACP client (`acp-session.ts`, `@agentclientprotocol/sdk/unstable`) starts the chosen connector (`connectors.ts`: `kiro-cli acp --agent-engine=v3`, or Claude Code through the `@agentclientprotocol/claude-agent-acp` dependency run with the server's own Node) in the working directory as soon as it is selected (a start failure is an `error` with its `connectorId`), and reports its settings as generic options (every `select` config option, e.g. Kiro CLI V3 and Claude Code; or Kiro V2 modes / models / metadata shown as Agent, Model, Effort), changed with `set_option`; protocol documented in `agent-socket.ts`. Serves `web/dist`. Token in `~/.my-code/token`. |
| `desktop/` | Electron runs the server in-process and opens the UI. Dev mode loads Vite on :5173. Optional CDP port for agents. |
| Agent tooling | `scripts/app.mjs` (start/stop/status) + Playwright CLI for snapshots and screenshots. See AGENTS.md. |
| Tests | `npm test` runs 180 server tests (`node:test`, `server/test/`, including a fake ACP agent). No web tests yet. Also verify with build + lint + typecheck + Playwright screenshots. |

## In progress

_Nothing in progress._

## Next up

Ordered by priority. Pick from the top unless the user says otherwise.

1. **Two servers share `~/.my-code/sessions.json`** (found 2026-12-13): each keeps its own copy in memory and rewrites the whole file, so a session started in the dev server disappeared from the sidebar when the installed app saved. Fix: re-read and merge before writing (or write per-session entries).
2. **`npm run typecheck -w web` checks nothing** (found 2026-12-14): `web/tsconfig.json` has `files: []` with references, so `tsc --noEmit` there does not check the app; use `tsc -b` or `-p tsconfig.app.json`.
3. **Choices, follow-ups** (not decided): Claude Code's own AskUserQuestion through ACP form elicitation in the same card; a text fallback for Kiro's plan-agent format (`[1]: … a. b. c.`).
4. **Maybe** (offered, not decided): a muted per-reply line ("+18k tokens · $0.04") under each
   finished reply; Kiro's `/recap` and `/context` (methods exist, see Decisions); Kiro plan credits
   through a short-lived V2 process (`/usage`), left out for now.

5. **More integrated git features, the rest** (user). Done: Changes panel, edit preview, commit box,
   History tab, new branch. Next, in this order (user asked for stash, rebase, a history graph and
   remote branches on top of the original list): (c) ~~pull / push~~ (done; the ↓ count needs fetch, step d) with ahead/behind counts
   (pull = `--ff-only`, push sets the upstream the first time, never force), (d) ~~remote branches~~ (done): fetch, remote branches in the branch list (switching creates the local tracking
   branch), a search field, (e) ~~stash~~ (done), (f) ~~history as a
   graph~~ (done),
   (g) **rebase** onto a branch, with conflict handling (state, abort, continue) built first;
   rebasing published commits needs a warning and a force-push only after asking (user: "enough
   for now" after the graph; left for later).
   Ideas: the preview for more of Kiro's file tools (only replace and write
   are known), and `MultiEdit` of Claude Code; discard a single block of changes; tell the agent
   when the user discarded files it changed (like panel commits); deselect a commit in History
   (Esc / click it again) to get the full list back. Keep using plain `git` via `server/src/git.ts` and
   never force anything without asking.
6. **Subagents, follow-ups**: check with a real agent a subagent's permission request and subagents
   that outlive the turn; check Kiro on the Mac (does it send ACP subagents, or need its own
   handling); report upstream that claude-agent-acp passes the background-launch acknowledgment on
   as the subagent's message. Maybe: running subagents under their session in the sidebar.
   Separate idea (user asked, not decided): delegate work to a new session, in its own worktree.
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
13. **`/api/dirs` console noise**: a missing folder while typing logs a 400 in the browser console,
    which agents may read as an error. Decide whether to keep 400.
14. **Trust patterns** for Kiro permission requests (`_meta.trustOptions`, e.g. "always allow `echo *`").
15. **Other Kiro V3 config options**: `autopilot` (on by default; Kiro still asked before shell
    commands in tests), `memoryReflection`, ... Decide which to show.
16. **Fewer empty Kiro sessions**: every page load and folder change runs `session/new`, which Kiro
    saves as "New Session" (hidden in the sidebar, but they pile up in Kiro's list). E.g. start the
    session only on the first prompt, or reuse the empty one.
17. **Long session list**: hide (or mark) sessions whose folder no longer exists (opening them
    is an error). Folding folders and a Recent group are done.
18. **Real session move for Kiro** (instead of the note): rewrite the workspace root in Kiro's
    `session.json` and the saved context in `messages.jsonl` with the process stopped, or use
    `session/fork` + delete once Kiro answers it. Kiro-specific, private format; check it first.
19. Later: offer agents from the ACP Registry
    (`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`).
19. **macOS app** (waiting for a Mac; user has none now): run the "Desktop apps" workflow, try the `.dmg`, decide on signing / notarization. The AppImage is untested too.

## Done

- 2026-12-15: Favourite agents (user; only global agents need stars; the picker gets its own button). Each connector names its setting that picks an agent config (`agentOption`: Kiro "mode", with 67 agents here; Claude Code "agent", which it sends only with custom agents in `~/.claude/agents`, none on this machine; its "mode" is the permission mode); sent with "hello". `model-cache.ts` is now a generic `ChoiceCache` (`models.json`, new `agents.json`; entries `{ choices, updatedAt }`, the old `models` key still read). `refresh_lists` (was `refresh_models`) starts the agent in the home folder and saves its models and its agent configs, so project agents stay out of `agents.json`; sessions update only the model list. `favouriteAgents` in settings.json. Settings has an Agents tab (connectors with an `agentOption`; it asks for a missing list by itself once); the Models and Agents tabs share `FavouriteSettings`. The prompt bar has an agent button (`components/agent-select.tsx`, Base UI combobox: search field, starred agents with a star and the current one, "Show more agents…"; typing searches all, project agents too); the agent setting left the Settings2 dialog. The agent and model pickers of the prompt bar are ghost buttons with chevrons (no border; a background on hover and while open), like the icon buttons next to them, with no lines between the controls, no icon on the agent picker, and "model | effort" with a thin vertical line inside the model picker (user's choices after trying no chevrons, lines between the controls, a dot and a dash); pickers in dialogs keep their border. The context use is a small ring (`ContextUsage`, plan-panel.tsx, now at the right end of the row above the prompt box: a grey track with the used share drawn clockwise from the top, blue up to 50%, yellow above 50%, red above 80%; hovering or focusing it shows the app's tooltip after 300 ms with the share to one decimal, the tokens if known, and "Details under Settings"; it was a native `title` before, which the user could not get to show; it is a ghost button with the pointer and a hover background, and a click opens the Settings2 dialog with the details, whose open state the prompt bar now holds) instead of "2%" (user's choices; a pie was tried and the user preferred the ring). 180 server tests (tests updated for the rename and agents); web build, lint, typecheck clean. Checked in the dev app: the Agents tab fetched Kiro's 67 and Claude Code's 0 agents (with a note), stars saved to settings.json, the short list, search "orchestr" (9), "Show more agents…" (67), picking an agent and back to Default; no console errors. Not checked: Claude Code with custom agents, Kiro V2, the Electron window. PR #88.
- 2026-12-15: Settings in a file (user: settings were lost on restart). Cause: they lived only in the page's `localStorage`, which belongs to its origin; the installed app falls back to a random port when 41730 is taken, the unpackaged desktop build always uses a random one, and the browser (:5173) and the app had separate stores. Now theme, notifications on/off, auto-approve rules, favourite models, interactive replies and the last agent are in `~/.my-code/settings.json` (server `settings-store.ts`: known keys in their shape only, the file read again before each change so two servers keep each other's changes, atomic 0600 writes). The server sends them with "hello" and stores `set_settings`; every other connection of that server gets "settings". Web `lib/settings.ts` is the one client store (`useSetting` / `setSetting`); `localStorage` stays a copy under the old keys, so the page shows them before the server answers; a value the file lacks but the page has (from before the file) is sent to it once, and a change made while offline is sent on reconnect. Theme provider, notifications, favourite models, auto-approve and interactive replies use it. Layout (panel widths, History split, diff options, folded folders) stays in `localStorage` only (user's choice). 180 server tests (1 new); web build, lint, typecheck clean. Checked with two isolated test servers on other ports sharing one temp settings file: changes in the dialog reached the file; a fresh page on the second port showed dark theme, the star and the auto-approve rule; old `localStorage` values were moved into the file; pressing D in one window switched the other window of the same server; no console errors. The test files were removed; your real `~/.my-code/settings.json` is created when your MyCode window next loads, from its current values. Not checked: the Electron window, the notification permission prompt on a new origin. PR #87.
- 2026-12-15: App settings with favourite models (user): a cogwheel at the bottom left of the sessions pane (moved there from the right, user) replaces the theme, notification and shield buttons and opens "Settings" with three tabs. General has Theme (System / Light / Dark; D still switches) and Notifications (On / Off; read-only when the browser blocks them). Models lists every agent's models with a star per row and a Refresh button. Auto-approve has the former dialog's content (`components/auto-approve-settings.tsx`). The prompt bar's settings button (this conversation's settings) now shows Lucide's Settings2 (sliders) without the hover turn, so it is told apart from the app's cogwheel (user agreed). Model lists: the server saves the model option of every "session" message in `~/.my-code/models.json` (`model-cache.ts`, written only on a change) and sends them as "models"; `refresh_models` starts the agent with a process of its own (`AgentSession.listModels`: session/new, read the model option or Kiro V2's `models`, session/delete where offered; 60 s limit), answered with "models_refreshed". Stars are kept in `localStorage` (`my-code.favourite-models`, per connector, `lib/favourite-models.ts`). The prompt bar's model and effort pickers are one button ("claude-sonnet-5.5 | High", `components/model-select.tsx`, a Base UI menu): its menu lists the starred models with a star and the current one, "Show more models…" (lists all of them in place, "Show fewer models" again), and the effort levels below a line; picking a model keeps the menu open (its effort levels may change), picking an effort closes it, as does picking a model without effort levels (after waiting up to 1 s for Kiro's late effort advert). Without stars it lists all models. 179 server tests (1 new); web build, lint, `tsc -p tsconfig.app.json` clean. Checked in the dev app (headless Chromium, light + dark): the three tabs, starring two Kiro models, Refresh for Claude Code (14 models, under 2 s) and Kiro (13 models; no Kiro session left behind), the short picker, "Show more models…", picking an effort and a model in one open menu, a picked non-starred model staying in the short list; no console errors. Not checked: the Electron window, a browser with notifications blocked, Kiro V2. The full model list in the menu has no search field (the earlier version had one). PR #87.
- 2026-12-15: Fork from a turn (user; the idea of T3 Code's Kiro adapter, no code copied): a small fork icon under each turn's last entry ("Fork from here") copies the conversation up to and including that turn into a new session of the same agent (ACP `session/fork`), stored as "<title> (fork)" in the same folder and opened with the original's settings; refused while a reply runs. `acp-session.ts` tracks turns (`TurnLog`) and sends `fork_point` after each turn, live and in a replay. Claude Code: forks at ACP session cursors (`clientCapabilities.session.cursors`; a cursor's anchor names the message or tool call, which names the turn); needs the SDK's `/unstable` entry point, whose schema knows `cursor_update`. Kiro: forks at `_meta.kiro.messageId`; Kiro names a message only live (`user_message_id_assigned`), so the ids are saved in sessions.json (`messageIds`, with a hash of each prompt's text) and found again in a replay; a fork keeps them. Kiro now starts with `--agent-engine=v3` (plain `acp` started V2 here, which has no fork; the stored Kiro sessions were already V3). Fake agent `--fork=cursors|kiro`, 3 new tests, 178 server tests; web build, lint, `tsc -p tsconfig.app.json` clean. Checked live in the dev app with real Kiro 3.10.1 and Claude Code (adapter 0.117): fork live and after reopening the session, the fork's next reply knew only the kept turns ("one, two"), light + dark, no console errors; the test sessions were deleted afterwards. Not checked: a turn that ends in tool calls only, a Kiro session compacted with `/compact`, the Electron window. Kiro sessions from before this change have no stored ids, so they show no fork buttons for their old turns. PR #86.
- 2026-12-14: Context note in its own file (user): the text of `choicesNote`, writing rules included, is in `server/prompts/context-note.md`, read once at startup; `{{title}}` holds only the session's title, on its own line under the title example, and that line is left out when there is no title; the leading HTML comment (what the file is, the MIT license of the rules) is not sent. `scripts/package.mjs` copies `server/prompts`. Checked: output byte for byte the same as before without a title (also for a hidden-note title); with a title the sentence now comes after the example and ends in a period; loads from `src/` under tsx and from a copy of the packaged layout; 175 server tests, typecheck clean. Item 6 (user): ```mermaid and ```html blocks are drawn (sandbox, no network); the writing rules are item 7. PR #85. Not run: a full `npm run package`.
- 2026-12-14: Writing rules (user): `choicesNote` has an item 6, "Write every reply following these rules", with the 28 unslop rules from pstack (Lauren Tan, MIT; numbers dropped, text unchanged) in `WRITING_RULES`. Credit and full MIT text in a `/*!` comment above it (checked: kept in `server/dist`). Sent only while "Interactive replies" is on; about 600-700 tokens more per prompt. 174 server tests, typecheck clean. Not checked: a live reply following the rules. PR #84.
- 2026-12-14: Grouped tool calls (user): two or more tool calls in a row show as one collapsed row ("Read 2 files, ran 3 commands"; `lib/tool-groups.ts`, `components/tool-group.tsx`), in the chat and the subagent panel, opening to the usual entries. Thoughts between two calls of a run are inside (one before the first or after the last stays outside); a call waiting for a permission answer stays outside; a group with a failed call opens by itself; while a call runs the row names it. Tool-call status is only the tick / X icon (the word for screen readers and as tooltip). "Go to bottom" no longer appears when a group is opened, or sticks when one is folded (it shows only on scrolling up; a size change can only hide it). Tried and dropped: the newest step in full below the group while running (too much flashing). Checked in the built app with a demo agent (collapsed, opened, failed, live, thoughts, dark, scroll cases); lint and `tsc -p tsconfig.app.json` clean. Not checked: a permission request inside a run; real agents. PR #83.
- 2026-12-14: Command descriptions (user): `choicesNote` has an item 5 asking the agent to always fill in the `description` input of its shell tool (a few words on why, "Check git status"), which the chat shows instead of the command. The user saw it work; the note is the same for all connectors, but the input name is only known for Claude Code's Bash and (per a code comment, not checked live) Kiro's execute_bash.
- 2026-12-14: Session titles (user): a session is "New session" (stored with `title: null`) until a reply names it in a ```title block or the user renames it; the agent's own session titles (Kiro's random ones, with the hidden note) and the first-prompt title are no longer used, which also settles the "Kiro titles show the hidden note" item. `choicesNote(currentTitle)` tells the agent the current title ("if it no longer fits, you may update it") when there is one; the title item reads "in your first reply, when the topic changes, or the conversation drifts". Removed `promptTitle`, `UNTITLED`, `blockTitle`. 172 server tests, build and typecheck clean; not tried with a real Kiro session. Risk: an agent that never writes a title block leaves the session as "New session".
- 2026-12-14: History list fills the tab (user): with no commit chosen the commit list takes the whole height of the History tab; the drag handle and the commit view appear on the first click, at the saved split (`history-tab.tsx`). Typecheck and lint clean; checked in the dev app at 1280 px (full list, then split + diff after a click, no console errors). A commit cannot be deselected yet. PR #80.
- 2026-12-14: Right panel and git UX (user; all of the review except auto-collapsing the sessions pane): the right panel takes the place of the messages (the row above the prompt and the prompt box stay below it, so panels can be switched and prompts typed; no resize handle; the messages keep their scroll position underneath) when docking it would leave the chat under 560 px; panel keys (`lib/panel-shortcuts.ts`, Ctrl on every system, caught before the prompt box and the terminal): ⌃⇧G Git, ⌃` Terminal (the key left of 1), ⌃⇧O Outline, ⌃⇧B Subagents, shown in the bar's tooltips (`overlay` in `App.tsx`; it only opens by itself when it fits beside the chat); right-bar buttons have tooltips saying what is inside (`ui/tooltip.tsx`, Base UI); fetch / pull / push moved from above the prompt into the git panel header (tooltips with the counts; git's answer in a line under it), the branch picker stays above the prompt; History has a draggable split between the commit list and the commit (`SplitHandle`, `my-code.historySplit`) and a tooltip with every ref in full; diffs get previous / next change buttons (`ChangeNav`) and a side-by-side view (`my-code.diffSideBySide`, long lines wrap); a file's changes can be discarded from its row (hover, then "Discard?" / "Delete?" for new files; `gitDiscard`, `discard` message); in a modified file with several blocks of changes each block has a checkbox, and only the ticked ones are committed (`parts` in `commit`: a temporary index from HEAD, `git apply --cached --unidiff-zero` of the chosen hunks, then the real index takes the committed files; refused if the file changed since it was shown; stash still takes whole files). 171 server tests; build, lint, typecheck clean; checked in the dev app at 1280 / 1600 px, light + dark, discard and a partial commit in a temp repo, no console errors after a fresh load. Not checked: the Electron window, a hook that fails during a partial commit, very large files (parts only) with block picks, ⌃⇧O / ⌃⇧B and ⌃` on a non-US keyboard. PR #79.
- 2026-12-14: Sessions pane scrollbar (user): the scrollbar sits at the pane's right edge (the wrapper is `w-66 -mr-6`, the list keeps its width with `pr-6`), and the search field + New session button stay fixed above the scrolling list. Checked geometry in the dev app (no console errors); the scrollbar itself is an overlay in headless Chromium, so not seen. Typecheck and lint clean.
- 2026-12-14: Richer session list (user): each row is 2–3 lines: title; last activity ("36 min ago", or "Working…" / "Waiting for your answer" while live) · a feature branch (hidden for `main` / `master`) · the context % from 70% (amber); the opening of the last reply on up to two lines. The agent's name is the icon (and tooltip). The server saves `preview` (`server/src/reply-preview.ts`, same rule as the Outline tab) and `branch` per session when a turn ends and sends them with `contextPercent` in "sessions"; old sessions get them after their next turn. A grey "⋯" at the end of the title line (on hover / focus) opens Rename (any session) and Delete (`components/ui/dropdown-menu.tsx`, shadcn). Folder headings fold (remembered, `my-code.folded-folders`; a search shows all), and a "Recent" group on top lists the 5 newest of all folders with their folder name (only with more than one folder, not while searching). 165 server tests; typecheck, lint, build clean; checked in the built app with sample sessions (light, dark, hover, menu, rename, folding; no console errors) and by the user. Not checked: the live states in the list. PR #77.
- 2026-12-14: "New session" is a square-pen icon button (ghost, tooltip "New session") right of the search field in the sidebar instead of a full-width button (user: looked ugly); with no saved sessions only the icon shows. Checked in the built app (light, dark, empty list, click; no console errors); tried by the user. PR #76.
- 2026-12-14: The end of the chat is no longer cut off (a new tool card or quick replies half below the prompt box): the scroll event of our own scroll to the end arrives a frame late and, if a card came in meanwhile, turned following off (now only a scroll up leaves the end); and the conversation area getting shorter (the row above the prompt box appearing, a taller prompt box) is followed too (the ResizeObserver also watches the scroll area). Both reproduced and checked fixed in Chromium with a page using the same logic (scrolling up still stops following, scrolling back down resumes); typecheck, lint, build clean; the built app loads with no console errors. Not checked with a real agent reply. PR #75.
- 2026-12-14: Sent messages no longer show the "To <agent> · <settings>" line above them (user: too busy); the `target` field of user entries is gone. Typecheck, lint and web build clean; not checked live (a dev server not started by the agent held :5173). PR #74.
- 2026-12-14: Auto-approved tool calls show a small shield next to their status (tooltip "Approved automatically by your auto-approve settings") instead of a line under the card (user: too busy). A request shown on its own (no tool call to put it in) keeps the line. Checked live with Claude Code; build and lint clean. PR #73.
- 2026-12-14: Search in long setting lists (user: "many agents"): a setting in the settings dialog with more than 8 values (e.g. Kiro's Mode, 60+ agents) opens as a list with a search field (`ChoiceSelect` `searchable`, Base UI Combobox; typing highlights the first match, Enter picks it). The prompt bar's model and effort pickers are unchanged. Checked live with Kiro: filter "review" / "plan", Enter picked semantic_reviewer and Plan; light + dark, no console errors. PR #72.
- 2026-12-14: More blocks in replies (user): besides ```choices, the agent can end a reply with ```input (a question and one field, `{question, default?, placeholder?, multiline?}`; the answer is sent as a message marked like a choices answer and shows in the card, also when replayed), ```replies (up to four quick answers as buttons under the latest reply; they send the text) and ```title (names the session when the turn ends, `server/src/reply-title.ts`; a user rename wins; the agent's own titles no longer replace a block title, `blockTitle` in sessions.json). One note tells the agent all four (`choicesNote`); `lib/choices.ts` is now `lib/reply-blocks.ts` (`parseReply`); the setting is "Interactive replies" (same `my-code.choices` / `set_choices`). No secret input on purpose. 160 server tests; build and lint clean; checked live with Claude Code: an input card (answered, shown in the card), title "Start a new project" from its block, quick replies "Yes, create the README" / "No, not yet" (sent, buttons gone), a reopened session, light + dark. Not tried with Kiro. PR #71.
- 2026-12-14: Auto-approve in MyCode (user): a shield button at the bottom of the sidebar opens "Auto-approve": tick tool kinds (read and search, edit, run commands, fetch, other), for all agents; MCP servers are approved per agent from an "Auto-approve “<server>”" button on the request (listed in the dialog, removable; only Claude Code names the server, Kiro's MCP tools fall under "other"). The rules live in `localStorage` (`my-code.auto-approve`) and are sent with `set_auto_approve`; the server answers "allow once" itself (`server/src/auto-approve.ts`), also in background sessions, and the card says "Approved automatically…". Nothing the agent allows by itself is touched, and a request without an allow-once option is still asked. 153 server tests; checked live with Claude Code in Manual mode: `touch` was approved with "Run commands" on and asked (Yes / No) with it off. Not tried: Kiro, an MCP tool, a request already open when the rules change (not changed, only new requests). PR #69.
- 2026-12-14: One app icon on every system: `desktop/assets/icon.png` (logo on a rounded grey plate; source `icon.svg`) replaces the black/white variants for the window, taskbar and dock (the dock does not add a plate to an icon set at run time). Packaged: Linux uses `icon.png`; the macOS bundle keeps the bare logo (`icon-black.png`) because macOS 26 plates it itself (tested: a pre-plated `.icns` ends up plate in plate). Not yet run in Electron or packaged.
- 2026-12-14: Tool cards say what a tool does: each starts with the tool's name as a small label (Claude Code's tool name; Kiro's from the ACP kind, as Kiro V3 sends no name) instead of an icon; a command shows the agent's description of it (Claude Code and Kiro both send one, optional), with the command at the top of the opened card; redundant words and paths are dropped from titles. Also: Claude Code's ```` ```console ```` fence around command output in reopened sessions is removed, and a tool call's `_meta` is merged across updates. 139 server tests; checked live with Claude Code and Kiro, light + dark; tried by the user. PR #67.
- 2026-12-13: The conversation timeline moved from a rail beside the chat into an Outline tab in the right bar (user: the rail looked busy): one row per prompt with the prompt, the reply's first sentence and counts, the prompt being read highlighted, click to jump; Alt+↑/↓ and the pinned prompt stay. Plus a "Go to bottom" button above the prompt box when scrolled up (jumps to the end and follows new text; first version got no real clicks, fixed). Checked with real mouse clicks, light + dark; tried by the user. PR #66.
- 2026-12-13: Choices as buttons: every prompt carries a hidden note (`choicesNote`, toggled with `set_choices`; "Choices as buttons" in the settings dialog, on by default) telling the agent to end with a ```choices block when it asks the user to choose; the chat shows it as a card (one click, or Send for several questions / multi-select; recommended option marked). The pick is sent with a marker and shown on the card, not as a message, also after reopening. Verified with real Kiro and Claude Code (cards, follow-up card, titles unaffected, replay). 136 server tests. PR #65.
- 2026-12-13: The conversation timeline hides when there is no room beside the text (under 32 px, e.g. a side panel dragged up to the chat) and comes back when there is, live while the panel edge is dragged. Alt+↑/↓ and the pinned prompt keep working. Checked with a mouse drag; user: "better". PR #64.
- 2026-12-13: Images named in agent replies are shown in the chat (thumbnails below the reply, `![alt](path)` inline, click for full size), like attached images. Paths absolute, `~/` or relative to the conversation's folder; not in code blocks or URLs; missing files show nothing. `GET /api/image` (token, image types only, ≤ 25 MB, 204 when none). Verified with a real Claude Code reply; no console errors; 135 server tests. PR #63.
- 2026-12-13: Long conversations no longer make the side panels and the sessions pane sluggish: chat entries memoized, off-screen entries skip layout and paint (`content-visibility: auto`), the timeline no longer re-renders the page every frame while a panel slides. Trace of a 355-entry session: React work ~1.2 s gone, hit-testing 663 → 226 ms, layout 312 → ~125 ms; timeline jumps still exact. User: "seems better". PR #62.
- 2026-12-12: Conversation navigation: a vertical timeline at the right edge of the chat (one circle per prompt; amber = waiting for you, red = finished with no reply, blue = edited files, filled = being read), tooltip with the prompt, the first sentence of the last reply (italic, grey) and counts (edits, failed tools), click to jump, current prompt pinned at the top, Alt+↑/↓ between prompts. ACP has no per-turn summary, hence the first sentence. Verified with Playwright (light + dark, no console errors). PR #61. Later: the full ReUI timeline as an Outline tab in the right panel.
- 2026-12-12: Linux desktop app checked by the user: the `.deb` installs, starts from the launcher and works.
- 2026-12-12: No default menu bar (File, Edit, View, Window) on Linux/Windows: `Menu.setApplicationMenu(null)` except on macOS; F12 / Ctrl+Shift+I toggles DevTools in dev. Verified by the user in the built `.deb`. PR #60.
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
- 2026-12-11: Commit box in the Changes panel: tick files (partial commits, new and deleted files, hooks run and their output is the error), message field, Commit; "Write message" asks the agent in the real session (one-line note in the chat, reply's ```commit block fills the box, box disabled meanwhile); the agent is told of panel commits in its next prompt. 85 tests; verified with real `kiro-cli` and Claude Code. PR #34.
- 2026-12-11: History tab in the Changes panel (tabs Changes | History): latest 100 commits of the branch, click one for its files and diffs (first commit too). 90 tests; verified in the browser. PR #35.
- 2026-12-11: "New branch…" in the branch picker: dialog, branch created at the current commit and switched to (changes come along), refusals shown in the dialog. 92 tests; verified in the browser. PR #36.
- 2026-12-11: Pull and push buttons (plain ↓ / ↑ arrows) with ↓ behind / ↑ ahead counts in the branch row: pull is fast-forward only, the first push sets the upstream, never forces, no password prompts. 95 tests; verified in the browser with a bare remote. PR #37.
- 2026-12-11: Fetch button (manual), remote branches in the branch list (switching creates the tracking branch) and a search field: the branch picker is a combobox. 98 tests; verified in the browser with a bare remote. PR #39.
- 2026-12-11: Stash: Stash button next to Commit (ticked files, new ones too), Stash tab with list, files and diffs, Apply / Pop / Drop (confirm); shared `commit-view.tsx` with History. 102 tests; verified in the browser. PR #40.
- 2026-12-11: History as a graph: lanes and merges drawn per commit, branch / tag / HEAD labels, "All branches and tags" toggle. 108 tests; verified in the browser. PR #41.
- 2026-12-11: Right bar with Git and Terminal buttons; the terminal runs the user's login shell in a PTY (`node-pty` 1.1.0, xterm.js 6.0.0), always dark, shell kept while Git is shown; `/term` WebSocket with the same protection as `/ws`; Vite proxy for `/term`. 112 tests; verified in the browser, also through Vite. PR #42.
- 2026-12-11: Syntax highlighting (Shiki 4.6.1, loaded on first use per language): fenced code blocks in replies and the diffs of the git panel and edit preview, coloured for light and dark. Verified in the browser. PR #43.
- 2026-12-11: Diffs fold unchanged lines: 10 lines around each change, folds reveal 50 lines per click, "Show whole file" toggle (remembered; back to changes folds again); the edit preview keeps 3 lines. Verified in the browser. PR #44.
- 2026-12-11: The model's reasoning: `agent_thought` forwarded, shown folded above the reply ("Thinking…", "Thought for N s"); Claude Code connector sets `CLAUDE_CODE_THINKING_DISPLAY=summarized`. 113 tests; verified with real `kiro-cli` in the browser and both agents over `/ws`. PR #45.
- 2026-12-11: Don't wait for the agent: git actions have their own queue (never behind a reply or a start), an agent start is called off when another agent / session / folder is chosen (a folder change restarts it there), the UI stays usable while an agent starts. 116 tests; checked with real Kiro and Claude Code over `/ws`. PR #46.
- 2026-12-11: Background sessions: a replying (or waiting) session works on when another is opened, is shown again mid-reply from what it kept, and closes when its reply ends; prompts no longer block the agent queue; sidebar shows working / waiting. 119 tests; verified with the fake agent and real `kiro-cli`. PR #47.
- 2026-12-12: Subagents (agent-started): card in the conversation, transcript in the right panel with Stop and a switcher, via ACP subagent sessions (`clientCapabilities.subagents`). 123 tests; verified with the fake agent and real Claude Code. PR #48.
- 2026-12-12: Lighter right bar (user): Lucide icons at 20 px, no shade behind it. PR #49.
- 2026-12-12: Reconnect: the page retries, reopens the session on screen and marks a cut-off reply. Verified with the fake agent (server restarts); not with real Claude Code. PR #51.

- 2026-12-12: Slash commands: a `/` menu from the agent's `available_commands_update`. PR #52.
- 2026-12-12: Attachments: paste / drop / pick images (also replayed), `@file` completion via `GET /api/files`. PR #53.
- 2026-12-12: Notifications when a reply is done or needs an answer while away (opt-in line, bell toggle). PR #54.
- 2026-12-12: Plans and context use (Claude `plan` with `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`; `usage_update`; Kiro's percent and credits from `session_info_update._meta`). PR #55.
- 2026-12-12: Session cleanup: search, rename, delete (also from the agent's history via `session/delete`). PR #56.
- 2026-12-12: Queued messages (server-side queue; remove, edit, given back on Stop / error). PR #57.
- 2026-12-12: UI polish after a review with the user: plan popover, "x%" by the model picker with details in the settings dialog (kept for reopened sessions), Claude plan limits (`quota/status`, warning from 80%, clear limit-reached message), header breadcrumb in line with the chat, red delete-only sidebar rows, image button / drag outline / full-size view, Kiro `/compact` via `_kiro/session/compact`. 134 tests; verified with real Claude Code and Kiro CLI 3.10.2. PR #58.
- 2026-12-12: Electron builds: `npm run package` (AppImage + .deb, .dmg on macOS), manual "Desktop apps" workflow, login-shell PATH, single instance, fixed port 41730. Linux packages built and the unpacked app smoke-tested; not yet installed or tried on macOS. PR #59.

## Decisions

Record decisions here so they are not re-discussed. Include the reason.

- **Third-party credit lives in the source comment only** (2026-12-14, user): the pstack writing rules carry their credit and full MIT text in a `/*!` comment above `WRITING_RULES`; no `THIRD_PARTY_NOTICES.md`. MIT only needs the notice with the copied text, and tsc keeps the comment in `server/dist`, so the packaged app has it too.
- **No application menu on Linux/Windows** (2026-12-12): the user found Electron's default bar ugly; macOS keeps the default menu because Cmd+C/V/Q depend on it.
- **Conversation timeline: own component, not ReUI's** (2026-12-12): the user tried ReUI's Timeline (hollow circles, roadmap dots) and preferred the hand-made thin line with small circles placed by position as more subtle. ReUI's fits a list with text (e.g. a later Outline tab).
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
- **Commit box lives in the Changes panel**, not a separate "Source control" tab (duplicate file list). A History tab comes later; branch ops go in the branch picker, pull/push next to Commit.
- **"Write message" is a chat request in the real session** (knows its context; hidden behind a one-line note). Rejected: throwaway session (no context, Claude leaves session files), `session/fork` (Kiro 3.10.1 never answers), `session/load` in a second process (read-only).
- **Panel commits are told to the agent** via a hidden `<my-code-context>` note in its next prompt, once, only for the session open at the commit.
- **Pull / push icons are plain arrows (↓ behind, ↑ ahead, with the counts)**: the same as VS Code and JetBrains show. Tried and rejected by the user: Lucide arrow-with-dot, Codicons `repo-pull`/`repo-push` (arrows of different length and height look misaligned) and Octicons `repo-pull`/`repo-push` (arrows point in different directions).
- **Fetch is manual** (user): only the fetch button and pull look at the remote; no background fetch, since it touches the network and can hang or fail on credentials. Remote branches shown are those from the last fetch.
- **Terminal = real PTY via `node-pty`** (user: yes to the native module): full terminal behaviour (vim, `git rebase -i`, password prompts). It is N-API with prebuilds, so it loads in Electron without a rebuild. The shell is the user's `$SHELL` as a login shell; `/term` has the same local-origin + token protection as `/ws`, no extra folder restrictions (the app runs locally only).
- **No message broker (Kafka etc.)** for concurrency: one local Node process, nothing has to survive a restart; plain promise queues per lane (agent, git, later per session) and AbortController do it.
- **Background sessions stay alive only while busy** (replying or waiting for a permission answer); an idle one is closed when left and reopened with `session/load` (fewer agent processes; proposed, not objected to). Git writes (commit, stash, branch switch, pull) stay locked while the reply on screen runs.
- **Subagents are shown inline** (a card where they start) with the right panel as the detail view, not a separate list tab: it keeps cause and effect together (agreed with the user).
- **Kiro's built-in slash commands are not offered** beyond `/compact` (user: "we dont need any of them for now"). Over ACP they are separate methods (`_kiro/session/recap`, ...), not in `available_commands_update`; the rest is TUI-only or covered by MyCode's own UI.
- **Plan limits only for Claude Code** (user): its adapter offers ACP `quota/status`; Kiro V3 has no such method, and asking Kiro's V2 engine was judged too unofficial for now.
- **Context use sits at the right end of the row above the prompt box, next to the plan-limit warning** (2026-12-15, user; it was in the prompt bar before, by an earlier decision that it belongs to the session and model): that row's right end holds how much room is left, and the prompt bar holds what is set for the next message. The row now also shows when there is context usage. A click on the ring opens the prompt bar's settings dialog, whose open state is in `App.tsx`.
- `/api/image` answers 204 (not 404) when a named image does not exist: replies often name images that are not there, and each 404 would be a console error that agents take for a bug.
- **Choices as buttons through a note in every prompt, not a skill or an MCP tool** (user agreed, 2026-12-13): a skill would also apply in the terminal; Kiro keeps MCP tools behind tool search and agent configs with a `tools` list filter them out. The note is sent with every prompt so it stays in view in long sessions and after compaction; it is listed (and can be turned off) in the settings dialog.
- **Conversation overview in an Outline tab, not a rail beside the chat** (user, 2026-12-13): the rail made the chat look busy; the panel has room for the prompt text and the reply's first sentence. Alt+↑/↓ and the pinned prompt stay.
- **Command cards show the agent's description, the command when opened** (user, 2026-12-13): an obscure command line says little at a glance; "description with the command dim below" was the other option, "description, then command on one line" was rejected.
- **Keep the name MyCode** (user, 2026-12-13): fine for a personal tool. Revisit before sharing it publicly (the name is generic and hard to search). Renaming touches the repo and package names, the Electron app name, `~/.my-code`, the `my-code.*` localStorage keys and the `<my-code-context>` tag.
- **Work directly on `master` in the main folder, no extra worktrees** (user, 2026-12-14), also while another session works there: keep changes uncommitted until the user asks to commit.
- **The right panel replaces the messages, not the prompt, instead of squeezing the chat; the sessions pane is never collapsed for it** (user, 2026-12-14; a partial overlay and a full replace were tried first). Docked beside the chat only while the chat keeps 560 px. **The panel buttons stay in the right bar** (user chose this over moving them above the prompt and dropping "N changed": a toggle far from its panel in wide windows, a busier prompt row); keyboard shortcuts cover quick opening.
- **Fetch / pull / push live in the git panel header** (user agreed, 2026-12-14), not above the prompt; the branch picker stays above the prompt.
- **Discard asks with a second press on the same spot** ("Discard?" / "Delete?"), like Drop in the Stash tab, not a dialog.
- **Fork keeps the chosen turn and its reply** (2026-12-15, user asked for fork from a turn like T3 Code): the button sits under the turn, the fork opens at once in place of the original. Claude Code forks at ACP session cursors, Kiro at its message ids, which MyCode stores because Kiro sends them only live.
- **Kiro runs with `--agent-engine=v3`** (2026-12-15): plain `kiro-cli acp` started the V2 engine on this machine, which offers no `session/fork` (the earlier note that fork "never answers in 3.10.1" was V2); MyCode's stored Kiro sessions were already V3 (`sess_` ids). The V2 code paths in `acp-session.ts` stay.
- **The ACP client uses the SDK's `/unstable` entry point** (2026-12-15): the stable schema rejects `cursor_update`, which Claude Code's fork needs; the API is the same.
- **App settings in one dialog** (2026-12-15, user): theme, notifications and auto-approve moved from icon buttons into the dialog behind the cogwheel at the bottom left of the sessions pane, next to the new Models tab. "Interactive replies" stays in the prompt bar's settings dialog (not asked to move). The cogwheel sits at the bottom left of the sessions pane and is reachable only with the pane open: a Ctrl+, shortcut or a header cogwheel was offered and declined.
- **Model lists come from a cache with a Refresh button** (2026-12-15, user chose it over starting every agent when the tab opens): Kiro takes seconds to start, and agents are only started when asked. Favourite models are per agent, because Kiro and Claude Code use different ids for the same model.
- **App settings live in `~/.my-code/settings.json`, layout in `localStorage`** (2026-12-15, user chose the app settings only): the file is shared by the browser, the dev app and the installed app; the UI owns the values, the server only stores them, and `localStorage` is a copy for a fast start. Last model and effort per agent are not stored (offered, not chosen).
