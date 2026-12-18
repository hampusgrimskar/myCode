# Backlog

The single source of truth for where this project stands. Read it at the start of every
session and update it before you finish (see "Working with the backlog" in AGENTS.md).

Last updated: 2026-12-18

## Project goal

Tango (formerly MyCode) is a UI for coding agents (for example `kiro-cli`). It runs in the browser and as a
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
Tango, of all agents and folders, from `~/.tango/sessions.json`, each with its agent's name; one
can be opened with its history (in its folder, with its agent), or a new one started. A folder change keeps the open session. A session left while it replies or waits for an answer works on in the background (spinner / amber dot in the sidebar) and can be opened again mid-reply. Subagents the agent starts show as cards in the conversation, their work in the right panel. Each conversation knows several repos (its folder's, those under it, and those the agent changes files in, also through shell commands); above the prompt the folder repo's branch (switchable, or a new one) and the uncommitted lines ("+x −y", per repo on hover), and a files icon with the number of files written outside git. The Git panel opens on Commit (tick files or blocks, message, Commit; "Generate message" asks the agent); Commit, History (commit graph, files and diffs of a commit) and Stash work on one repo with a picker, fetch / pull / push in its header. A Files panel lists the files outside git the agent wrote or read, and pinned ones, with their text. A bar at the right edge opens the Git panel, the Files panel or a Terminal (a real shell, always dark) in the same place. A file edit that asks permission shows
its change in context above Allow/Deny. The prompt box has a `/` command menu, `@file` completion, image paste / drop / pick, and queues a message sent during a reply; the agent's plan opens from the row above it, the context % sits by the model picker with details (and Claude's plan limits) in the settings dialog. Sessions can be searched, renamed (from the header breadcrumb) and deleted, and forked from any turn (a fork icon under the turn); notifications tell when a reply is done or needs an answer. `npm run package` builds the installable app (AppImage / .deb, .dmg on macOS).

| Area | State |
|---|---|
| `web/` | Vite + React 19 + Tailwind 4 + shadcn/ui (Base UI, nova preset). One chat page: full-width header with sidebar toggle and the Tango logo (`components/logo.tsx`, follows the theme) on the left and the working-directory picker (`components/directory-picker.tsx`) on the right; a sliding session sidebar (`components/session-sidebar.tsx`) on its own shade (`--sidebar`, full height) with a cogwheel at its bottom left that opens the app settings (`components/app-settings.tsx`: General = theme and notifications, Models = star favourite models per agent from `~/.tango/models.json`, Auto-approve); a scroll area up to the window's right edge with a centred `max-w-3xl` column for the conversation with Markdown replies (`components/markdown.tsx`; Mermaid and sandboxed HTML blocks in `components/rich-blocks.tsx`), tool call entries (`components/tool-call-entry.tsx`, permission buttons inside), auto-scroll while at the bottom, a spinner + shimmer "Thinking…" indicator (`components/thinking-indicator.tsx`), the agent choice in an empty conversation (`components/agent-choice.tsx`), prompt box ("Ask <agent>…") with the model and effort selects (`components/choice-select.tsx`), a cogwheel that opens the other options in a dialog (`components/session-settings.tsx`; `isMainOption` / `describeOption` in `lib/agent.ts`) and a Send/Stop button (`components/prompt-input.tsx`). State in `lib/agent.ts`. |
| `server/` | `startServer()` on 127.0.0.1: `GET /api/health` (public), token-protected `/api/*` (`GET /api/dirs`) and `/ws`. `/ws` = one conversation at a time (new, or opened with `session/load` from the sessions started in Tango, kept in `session-store.ts` → `~/.tango/sessions.json`: connector, id, folder, title from the agent's `session_info_update`, last turn): ACP client (`acp-session.ts`, `@agentclientprotocol/sdk/unstable`) starts the chosen connector (`connectors.ts`: `kiro-cli acp --agent-engine=v3`, or Claude Code through the `@agentclientprotocol/claude-agent-acp` dependency run with the server's own Node) in the working directory as soon as it is selected (a start failure is an `error` with its `connectorId`), and reports its settings as generic options (every `select` config option, e.g. Kiro CLI V3 and Claude Code; or Kiro V2 modes / models / metadata shown as Agent, Model, Effort), changed with `set_option`; protocol documented in `agent-socket.ts`. Serves `web/dist`. Token in `~/.tango/token`. |
| `desktop/` | Electron runs the server in-process and opens the UI. Dev mode loads Vite on :5173. Optional CDP port for agents. |
| Agent tooling | `scripts/app.mjs` (start/stop/status) + Playwright CLI for snapshots and screenshots. See AGENTS.md. |
| Projects | On `feat/projects-store` (draft PR, WIP), not on master: projects in `~/.tango/projects.json`, a project picker instead of the folder picker, the sidebar by project, extra trusted folders passed to agents. See "In progress". |
| Tests | `npm test` runs 226 server tests (`node:test`, `server/test/`, including a fake ACP agent). No web tests yet. Also verify with build + lint + typecheck + Playwright screenshots. |

## In progress

**Projects** (Next up item 1), on branch `feat/projects-store`, draft PR #117 marked WIP (not to
be merged yet). Built in steps, no design doc (user).

*Intended design.* A session belongs to a project instead of a folder. A project has a root
folder, where its sessions start, and extra folders the user trusts, which its agents may work in
too. A project is empty, with its own root in the projects folder (`~/TangoProjects/<slug>`
by default, set in App settings, General), or made from an existing folder or repo, which is then its root. Nothing is written into the user's folders or
repos, and no symlinks are used (see Decisions). The extra folders reach the agents by their real
paths as ACP `additionalDirectories`. New sessions pick a project, the sidebar groups sessions by
project, the Files view becomes a file explorer of the project's folders with the agent's changes
marked, and the Git view's repo picker lists the project's repos. Tracking of files outside the
project (command paths, the "outside git" list) goes away. Decided points: a session moves
between projects only (no folder change within one); taking a folder out deletes nothing;
terminals start in the project root; the migration keeps each session's `cwd`, so it can be
undone; a project cannot be deleted while sessions start in it.

*How it works now.*
- Data: `~/.tango/projects.json` (`server/src/project-store.ts`, `ProjectStore`), read again on
  each change and written atomically. `Project {id, name, root, folders, own?, createdAt}`. One
  project per root. A session's project is the one whose root equals the session's `cwd`, so
  sessions carry no project id. Extra folders are stored by their real path; the root cannot be
  one.
- Migration: `sendSessions` calls `ensure`, which makes a project, named after the folder, for
  every session folder without one. The current folder becomes a project once a session in it
  is saved (its first prompt).
- Agents: `AgentSession.start` passes the project's extra folders that still exist as
  `additionalDirectories` on `session/new` and `session/load`, only when there are some.
- Socket (`agent-socket.ts`): "projects" after hello and after each change; `create_project
  {name, root?, open?}` (`open: true` then works in it, as `set_cwd`), `rename_project`,
  `delete_project`, `add_project_folder`, `remove_project_folder`. After a folder change the
  session on screen in that project, when idle, starts again with the folders, the same
  conversation (`restartWithFolders`); one that is replying gets them at its next start.
- UI: `components/project-picker.tsx` replaces the folder picker under the agent cards and in
  the status bar. Its menu lists the projects (name and root, the current one checked), "Folders
  of <project>…", "New project…" (a name, an empty project) and "New project from a folder…" (the
  folder's name; a folder that already has a project opens that project).
  `components/project-folders-dialog.tsx` lists the root and the extra folders with remove
  buttons; "Add folder…" picks a folder, then asks "Do you trust this folder?".
  `components/folder-picker.tsx` (was `directory-picker.tsx`) is `useFolderPicker`, the folder
  dialog alone (the system dialog in the desktop app). The sidebar names its groups by project
  (the folder's name when a folder has no project). `lib/agent.ts`: `projects`, `createProject`,
  `addProjectFolder`, `removeProjectFolder`.

*Done.*
- Step 1 (`e0b19a7`): the store, the migration, the folders passed to agents, the socket messages.
  Tests: `project-store.test.mjs` (5) and a socket test.
- Step 2 (`0c0585b`): the project picker, new projects, the sidebar by project. Also a fix:
  closing the socket while an agent started left the agent running (the test suite hung); the
  start is now aborted, and a start that ends after the close is closed.
- Step 3: the folders dialog with the trust prompt, and the restart of the idle session on
  screen. The socket test checks that adding and removing a folder reach the open session.
- The folders note for Kiro (uncommitted). Tested with real Kiro V3 and Claude Code (scripts
  `.agent/kiro-search.mjs`, `kiro-fork.mjs`, `claude-search.mjs`, `kiro-note.mjs`; Tango's
  files in `/tmp`): Kiro puts `additionalDirectories` in its session's `rootPaths`, and its
  search tools cover them, but it tells its model the workspace folders only when a session is
  created. After a `session/load` (a restart or a move) the model does not know them; a
  `session/fork` copies the old list too. Claude Code tells its model again on every start. So
  `Connector.foldersOnlyAtStart` (Kiro) and `StoredSession.createdWith` (the extra folders at
  creation, copied to forks); a session opened with other folders gets `foldersNote` with its
  next prompt (hidden in replays and search like the other notes). Checked with real Kiro: after
  a restart it named both folders and the file's absolute path. New socket test with a fake
  connector marked like Kiro.
- The new project model (uncommitted; decision "A project's own folder"): `create` always
  makes a folder of its own (`own: true`) and links the folder given (`create_project {name,
  folder?}`, was `root`); the menu item is "New project with a folder…"; a folder that is the
  root of an older project opens that one. `server/src/project-files.ts` (`writeProjectFiles`,
  called in `ensureSession` before the agent starts, so also after a folder change's restart):
  `.tango/project.json`, `.tango/linked-instructions.md` (each linked folder's `AGENTS.md` and
  `CLAUDE.md`, 32 KB each at most), `CLAUDE.md` (`@AGENTS.md`, `@.tango/linked-instructions.md`;
  a CLAUDE.md without Tango's first line is the user's and is kept), links in `.claude/agents`
  and `.claude/commands` (first name wins, the user's files kept, links to folders no longer
  linked removed). Never `AGENTS.md`. The Git panel lists the linked folders' repos too
  (`scanWorkspace`). Tests: `project-files.test.mjs` (3), store and socket tests changed; 229 of
  230 (known Kiro fork test). Checked with real Kiro V3 and Claude Code through Tango's socket
  (`.agent/project-model-real.mjs`): Kiro had the repo's `AGENTS.md` and steering, Claude Code
  the repo's `AGENTS.md` and `CLAUDE.md` and its agent in the picker, both edited `pom.xml` in
  the repo, nothing written into the repo. Browser (server with HOME in `/tmp`): the menu item,
  the dialog text, the project in `~/TangoProjects/repo` with the folder linked, no console
  errors.
- Step 4 (uncommitted): the Files panel is a tree of the project's folders (its own and the
  linked ones; `components/files-panel.tsx`, the old list and `lib/change-origin.ts` are gone).
  Folders are listed when opened (user: on demand) with the new socket message `list_dir`
  (`dir_listing`, folders first, 2000 entries at most), and again after each change the agent or
  git reports; everything shows, git-ignored files too (user), but `.git` and `.DS_Store`. Marks:
  git's in a repository (A new or untracked, M changed, from "repos"), the agent's outside git (A
  created, M written, R read, from "files"); a folder with changes in it gets a dot. A click opens
  the file in the preview tab, a double click in its own; hover: mention, copy path, open (desktop).
  Server: `get_file` and `list_dir` take any file or folder of the project on screen (its working
  folder and linked folders, by real path, so a link out is refused), also before an agent
  started; files outside the project are no longer followed: the command paths
  (`command-paths.ts` and its test deleted), the repositories elsewhere a command or edit
  touched, files listed elsewhere in a ```files block; pins (`pin_file`) removed; the write
  watch covers the linked folders too (`watchAll`). The "written outside git" chip above the
  prompt is gone; the Files view shows whenever there is a working folder. Tests changed (the
  files test uses the V3 fake agent: the plain one's session ids repeat across tests); 225 of 226
  (known Kiro fork test). Browser (server with HOME in `/tmp`): a project with a repo linked, the
  tree with both roots, `node_modules` listed, `src/main.ts` M and `src/new.ts` A, a click opened
  the file in a tab, no console errors.
- The files note dropped (uncommitted): `server/prompts/files-note.md` asked the agent to list
  files written outside the working folder in a ```files block, which step 4 no longer shows;
  the write watch covers all the project's folders and edit/read tool calls are followed, so the
  note, the block's reading (`reply-files.ts`) and the "read" marks it gave go. The chat still
  hides a ```files block (older sessions' replies). Tests: the three block cases removed, the
  note test expects the behaviour note only; 222 of 223 (known Kiro fork test).
- A new project starts a new session (user): `create_project` with `open` ends the session on
  screen ("conversation"), sets the folder and starts the same agent there, so the open session
  stays in its project; picking a project still moves it. Socket test.
- Delete moves on (user): deleting the project worked in sets the working folder to the project
  of the newest session, else the oldest project left (none left: it stays). Socket test.
- Rename and delete in the UI (uncommitted): the project menu has "Rename <project>…" (a dialog
  with the name; only the name in Tango changes) and "Delete <project>…" (a confirmation: Tango
  forgets it, nothing is deleted from disk), for the current project. Delete is disabled, with
  the reason in its tooltip, while saved sessions start in it (the server refuses it too).
  `agent.ts`: `renameProject`, `deleteProject`. Browser (server with HOME in `/tmp`): a project
  made, renamed, deleted, `projects.json` empty after, its folder kept, no console errors. Not
  checked: the disabled Delete with sessions (no agent could log in there).
- A folder of many repos (user: link repos one by one): only a linked folder's own
  `AGENTS.md`, `CLAUDE.md` and `.claude` are used, not those of the repos inside it, though the
  agents can work in all of them. A warning in the trust prompt was built and removed again
  (user: it only informed and changed nothing).
- Projects folder (uncommitted, user): empty projects no longer go to the hidden
  `~/.tango/projects` but to `~/TangoProjects/<slug>` (like JetBrains' `~/IdeaProjects`), or
  to the folder of the app setting `projectsFolder` (General tab: the path, Change… with the
  folder dialog, Reset). `projects.json` stays in `~/.tango`. The New project dialog names the
  folder. Projects made earlier in `~/.tango/projects` stay there. Socket test: with the
  setting an empty project goes to that folder. Checked in the browser on a server with HOME in
  `/tmp`: the row, Change… to another folder, the setting stored, a new project made there.
- Tests: 225 of 226 (the known Kiro fork test fails, on master too). Checked in the browser: the
  sidebar groups, the menu and both new-project dialogs (on the real `~/.tango`, cancelled), and
  on a second server with HOME in `/tmp`: create a project from a folder, add a folder through
  the trust prompt, remove it, `projects.json` right, no console errors.
- Not checked: real agents through Tango with extra folders (an ACP test earlier, outside Tango,
  used the same field), the restart with a real agent, the status bar picker in an open session,
  the desktop app's folder dialog.

*Left to do.*
- Projects made before the new model (a user's folder as their root, from `ensure` for older
  sessions) stay as they are; to decide later: convert them (own folder, the old root linked,
  sessions moved) or leave them.
- The Git view's repo picker lists the project's repos (the root's and those in extra folders).
- Moving a session to another project: the picker calls `set_cwd`, which moves an open session;
  not checked from the UI yet.
- Later: snapshots of plain folders with a separate git dir under `~/.tango` (`--git-dir` /
  `--work-tree`, nothing added to the folder); the Files watcher goes after that.
- Then: take the PR out of draft and merge when the user says so.
- Next step: step 4.

## Next up

Ordered by priority. Pick from the top unless the user says otherwise.

1. **Projects** (user, 2026-12-18; see Decisions): sessions belong to a project instead of a folder. A project is empty (its own folder `~/.tango/projects/<name>`) or made from an existing repo or folder (that folder is its root, nothing written into it); more repos and folders can be added after a "Do you trust this folder?" prompt and are passed to the agent as ACP `additionalDirectories` on every `session/new` and `session/load`. New sessions pick a project; the sidebar groups by project; the status bar's folder picker becomes a project picker; the Files view becomes a file explorer of the project's folders (files the agent changed marked); the Git view's repo picker lists the project's repos. No tracking of files outside the project any more (command paths, the "outside git" list). On first start each folder with sessions becomes a project. In progress (see "In progress"): steps 1 to 3 done, on a draft PR.

2. **Agent-set views** (user, 2026-12-16): the agent switches the UI to fit the work, with a
   ```view block like the ```title one (e.g. `{"type": "spec", "path": "docs/auth-spec.md"}`),
   described in a note in `server/prompts/`. Ideas: `spec` (chat left, rendered doc right, comments
   on sections), `review` (files, diff, findings on the lines), `slides` (.pptx thumbnails and
   preview), `chat` (today's UI). Proposed: the user's choice wins over the agent's; the current
   view is told to the agent every turn; the agent gives type + data, never layout; views we can
   infer (opening a .pptx) need no block. Start with `spec`, to see whether agents switch at the
   right time; `slides` last.
3. **Two servers share `~/.tango/sessions.json`** (found 2026-12-13): each keeps its own copy in memory and rewrites the whole file, so a session started in the dev server disappeared from the sidebar when the installed app saved. Fix: re-read and merge before writing (or write per-session entries).
4. **`npm run typecheck -w web` checks nothing** (found 2026-12-14): `web/tsconfig.json` has `files: []` with references, so `tsc --noEmit` there does not check the app; use `tsc -b` or `-p tsconfig.app.json`.
5. **Choices, follow-ups** (not decided): Claude Code's own AskUserQuestion through ACP form elicitation in the same card; a text fallback for Kiro's plan-agent format (`[1]: … a. b. c.`).
6. **Flaky test** (found 2026-12-16, fails about 1 in 4 on master): "fork at Kiro's message ids"
   polls until any message ids are stored, then asserts 3 (`2 !== 3`); poll for all three.
   **Maybe** (offered, not decided): a muted per-reply line ("+18k tokens · $0.04") under each
   finished reply; Kiro's `/recap` and `/context` (methods exist, see Decisions); Kiro plan credits
   through a short-lived V2 process (`/usage`), left out for now.

7. **Git redesign, follow-ups** (from the review redesign, 2026-12-15): (a) session and turn
   baselines (a `git stash create` snapshot per repo at session and turn start) for "This
   session" / "Last turn" views in Review; (b) line comments on diffs, sent to the agent as one
   prompt; (c) hosts from the remote URL: GitHub / GitLab PR or MR links and creation, Gerrit
   `refs/for` push and Change-Id; (d) repos the agent only commits in (clean afterwards) are not
   found; paths built in scripts or variables are not seen; (e) the branch picker shows only for the folder's own repo: let Commit / History switch
   branches of the repo they show.
8. **More integrated git features, the rest** (user). Done: Changes panel, edit preview, commit box,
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
9. **Subagents, follow-ups**: check with a real agent a subagent's permission request and subagents
   that outlive the turn; check Kiro on the Mac (does it send ACP subagents, or need its own
   handling); report upstream that claude-agent-acp passes the background-launch acknowledgment on
   as the subagent's message. Maybe: running subagents under their session in the sidebar.
   Separate idea (user asked, not decided): delegate work to a new session, in its own worktree.
10. **Codex connector** via `@agentclientprotocol/codex-acp` (verify the package exists on npm
   first), like the Claude Code one.
11. **Local title model** (discussed, left for later): node-llama-cpp + a small Qwen (e.g. Qwen3
   0.6B Q4_K_M) titling sessions of agents that send no `session_info_update`. Weigh the native
   module in Electron, a ~0.5 GB download and RAM against agents' own titles.
12. **Content-Security-Policy** for the web UI (removes the Electron security warning).
13. **Test setup for `web/`.** Pick a runner (e.g. Vitest) and add it to `npm test`.
14. **Bundle size**: the web bundle is 581 kB (187 kB gzip) since react-markdown; Vite warns above
    500 kB. Split if it matters (e.g. lazy-load the Markdown renderer).
15. **Electron install step.** The Electron binary did not download during `npm install` on the
    first machine; it needed `node node_modules/electron/install.js`. Investigate or document.
    On Ubuntu 24.04 (`kernel.apparmor_restrict_unprivileged_userns=1`) Electron aborts unless
    `chrome-sandbox` is root-owned 4755 (undone by `npm ci`) or an AppArmor profile allows `userns`
    for `node_modules/electron/dist/electron`. Both need sudo.
16. **`/api/dirs` console noise**: a missing folder while typing logs a 400 in the browser console,
    which agents may read as an error. Decide whether to keep 400.
17. **Trust patterns** for Kiro permission requests (`_meta.trustOptions`, e.g. "always allow `echo *`").
18. **Other Kiro V3 config options**: `autopilot` (on by default; Kiro still asked before shell
    commands in tests), `memoryReflection`, ... Decide which to show.
19. **Fewer empty Kiro sessions**: every page load and folder change runs `session/new`, which Kiro
    saves as "New Session" (hidden in the sidebar, but they pile up in Kiro's list). E.g. start the
    session only on the first prompt, or reuse the empty one.
20. **Long session list**: hide (or mark) sessions whose folder no longer exists (opening them
    is an error). Folding folders and a Recent group are done.
21. **Real session move for Kiro** (instead of the note): rewrite the workspace root in Kiro's
    `session.json` and the saved context in `messages.jsonl` with the process stopped, or use
    `session/fork` + delete once Kiro answers it. Kiro-specific, private format; check it first.
22. **Later**: offer agents from the ACP Registry
    (`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`).
23. **macOS app** (waiting for a Mac; user has none now): run the "Desktop apps" workflow, try the `.dmg`, decide on signing / notarization. The AppImage is untested too.

- **Failing test: "fork at Kiro's message ids"** (found 2026-12-17): fails in the full `npm test`
  run, passes alone; fails on master too, so not caused by the Tango rename.
- **Check that the Darcula theme is saved** (found 2026-12-18): after updating the installed app,
  pick Darcula and check `~/.tango/settings.json` keeps "darcula" (it reverted to "dark" while the
  older Tango.app ran).

## Done

- 2026-12-18: Unread sessions (user: see when a session left working needs attention again). A turn that ends while another session is on screen marks it `unread` (`StoredSession.unread` in `sessions.json`, sent in "sessions"); opening it clears the mark and sends the list at once. The sidebar puts unread sessions first, in Recents and their folder, with a bold title and a blue dot with "Done · <time>". Fixed on the way: an agent that replays nothing on open replaced the stored transcript with an empty one; the copy now stays. New server test; 219 of 220 tests (known Kiro fork test). Checked live with Claude Code: "Working…", then "Done · now" with the dot at the top, gone once opened. PR #116.
- 2026-12-18: App icon rim (user: the icon looked smaller than the others in the dock). Measured: the plate was already Apple's size (824 of 1024 px with 100 px margin, the same as Spotify's); the near-black plate (#121218) blended into macOS 26's dark dock. `desktop/assets/icon.svg` got a light inner rim (12 px, white at 35 % at the top to 10 % at the bottom) and a sheen on the top half (10 %); `icon.png`, `icon.icns` (10 sizes), `icon.ico` (16 to 256 px) and `linux/*.png` rendered again with rsvg-convert and iconutil. The brand kit's copy (`brand/kit-aurora/icons/app`) is unchanged. Not checked: the icon in the packaged app's dock. PR #115.
- 2026-12-18: Side panel and file tabs (user, VS Code's source control as the model). The right bar is gone: a drawer icon at the right end of the top right pane's bar opens a resizable side panel (`components/side-panel.tsx`; 260 px to 60 % of the window, state in `tango.sidePanel`/`tango.sidePanelWidth`) with Git, Files, Outline and Subagents views across its top (counts, tooltips with keys); their shortcuts and the status bar chips open it on their view. Git, Files and Outline are no longer tabs; subagents and terminals still are. The Git view is one column (`changes-panel.tsx`): commit form above folding Changes and Stash sections, History below with a bar between. A changed file, a commit's or stash's file, or a Files view file opens in the preview tab (italics, replaced by the next one; double click keeps it, user's choice; `previewTab`, `keepTab` in `lib/tabs.ts`; `components/diff-tab.tsx`, `components/file-tab.tsx`); diffs kept per file (`fileDiffs` in `agent.ts`); the ticked files and blocks are shared by the Git view and a diff tab (`lib/commit-selection.ts`). Checked in web mode with DOM tests (preview, keep, commit diffs, block ticks, Files tab), 218 of 219 tests (known Kiro fork test). Not checked: a real commit or stash from the new view, Rounded and light themes, Electron. PR #114.
- 2026-12-18: Tab keys (user: Cmd+W closed the whole app). New keybind actions `previousTab`, `nextTab`, `closeTab` (`lib/keybinds.ts`): Cmd+Left/Right on macOS (line start and end stay Ctrl+A/E, user agreed), Ctrl+PageUp/PageDown elsewhere (Ctrl+Left/Right moves by word there), Cmd/Ctrl+W. They act on the focused pane, wrap around, and work in the prompt box and the terminal; Cmd+W does nothing on the chat tab. The desktop app's macOS menu leaves Cmd+W to the page and closes the window with Cmd+Shift+W (`desktop/src/main.ts`). Checked in web mode (switching, wrap, closing, prompt text kept, settings list, no console errors); the user checked Cmd+W in the desktop app. Not checked: Linux and Windows keys. PR #113.
- 2026-12-18: Sessions list rows (user: uneven gaps, and a strip at the right where the row backgrounds stopped). Flat themes: rows across the whole panel, square, text in line with the logo; the list hides its native scrollbar (classic scrollbars take a strip nothing is drawn under) and draws its own over the rows (`components/scroll-thumb.tsx`: solid grey, shown while scrolling, on hover and while dragged, fades after 0.9 s, draggable). Rounded themes: rounded rows with 8 px on both sides and the native thin scrollbar in the right gap. Darcula's row highlight `--sidebar-accent` is a neutral grey #4b4f52 instead of the selection blue #4b6eaf (titles 4.3:1 instead of 2.6:1). Checked in web mode: row and panel widths, the thumb's show and hide, a drag, no console errors; the user checked Darcula in the app. Not checked: classic scrollbars in a test (headless Chromium draws overlay ones), Electron, light theme. PR #112.
- 2026-12-18: Faster session opening (user: opening took long and then scrolled from top to bottom). PR #110: the history replays out of sight behind an "Opening…" loader (`TangoSpinner`, shimmering text) and shows once its height has settled, already at the end. PR #111: a gzip transcript per session (`server/src/transcript-store.ts`, `~/.tango/transcripts/<connector>/<session>.json.gz`; kept types only, text chunks joined, tool calls in their last state, output cut at 20,000 and diffs at 50,000 characters), saved at each turn end and after each opening, deleted with the session. `open_session` sends it as one `history` message, then `history_shown`, and starts the agent quietly; another number of user messages in the agent's history sends `history_reset` and the agent's history. The client renders the last 40 items first and earlier ones above them 60 at a time. Fixed a scrollbar at the window's edge: `mermaid.render` measured diagrams in a box appended to `<body>` (now a fixed box left of the window, `mermaidMeasureBox` in `rich-blocks.tsx`). Measured: Kiro 25 messages 1.39 s first open, 0.13 s later; a 217-item session shown 50 ms after the click (was about 1.9 s), all items after about 400 ms, no frame away from the end. 218 of 219 tests (known Kiro fork test). Not checked: Electron, a session changed elsewhere with the same number of user messages (old copy shown once).
- 2026-12-18: Smooth thought lines (user: the brain-icon "Thinking" did not appear smooth like the rest). Entries that join a tool group already on screen rise and fade in (`.chat-enter` per row, `animate` prop of `ToolGroup` from App; the rows a group had when it appeared and replayed histories are not animated). Opened reasoning streams through `useSmoothText`; "Thinking…" fades to "Thought for N s" (`.fade-in`, only for a thought seen thinking). Typecheck, eslint, build pass; checked with a live Claude Code run (rows faded in one by one), a live Kiro run and a replayed session (no animation), no console errors. Not checked: a live thought (neither agent sent reasoning in the test replies). PR #109.
- 2026-12-18: Tabs, step 2 (user): drag tabs and split panes. A tab is dragged along its bar to reorder it (a line shows where), into another pane, or near an edge of any pane (25 %) to open a new pane on that side, left, right, top or bottom, as often as wanted. The layout is a tree of splits (`Layout` in `lib/tabs.ts`; `splitTab`, `moveTab`, `resizeSplit`, `evenSplit`, `layoutBoxes`); a split in the same direction gets another part; a pane without tabs goes away and its neighbour takes the space. Each pane has its own bar and "+"; new tabs open in the pane clicked last; the chat tab moves like the others (not closable). Every line between panes can be dragged (each part at least 160 px), moved with the arrow keys, double clicked for equal sizes. Contents keep their elements when they move, so terminals and the chat are not restarted. Tabs belong to their session (see Decisions). The right bar marks every shown panel. Typecheck, eslint, build pass; checked in web mode with real mouse drags (reorder, between bars, three panes side by side with the right one split, both kinds of line, closing a pane, two sessions with their own terminals). Not checked: Electron, light and Rounded themes, subagent tabs side by side. PR #108.
- 2026-12-18: Darcula themes (user): "Darcula" and "Rounded Darcula" in the theme list and Cmd+K. IntelliJ Darcula colours as a `darcula` class on top of `dark` (`index.css`; `baseOf` in `theme-provider.tsx`), and a Darcula Shiki theme (`lib/darcula-shiki-theme.ts`) as a third colour set of the highlighter (`--shiki-darcula`), for code blocks and diffs. The D key goes Darcula to Light to Dark. Typecheck, eslint, build pass; 210 of 211 tests (the known Kiro fork test). Screenshots of both themes with the class set by hand; a Javadoc token gets `#629755` italic. Not verified: saving the theme. The dev server stored and echoed "darcula", but `settings.json` was back to "dark" within seconds while the older installed Tango.app ran (likely it drops the unknown theme). PR #107.

- 2026-12-18: Tabs, step 1. A tab bar at the top of the window: the chat tab (agent icon + session name, double click renames; the breadcrumb `session-title.tsx` is gone) is pinned first, then Git, Files, Outline, each subagent and each terminal (`lib/tabs.ts`, `components/tab-bar.tsx`; arrow keys, middle click closes, "+" opens a terminal). Each tab fills everything below the bar, prompt included; Chat brings the messages back; no side-by-side pane, resize handle or auto-opened Git tab any more. Panels lost their border and their own X. The selected tab is a rounded box with a purple border and fill. Logo + sessions toggle sit above the sessions (the toggle moves to the start of the tab bar when they are hidden). The folder picker moved to the status bar (folder name, full path on hover). New themes "Rounded Dark" / "Rounded Light" (`islands` class, `islands:` variant): the main area is a rounded box with 6 px gaps. Terminals belong to the window and keep their shells across conversations; closing a terminal tab ends its shell. Typecheck + lint pass; 210 of 211 server tests (the Kiro fork test fails on master too); checked in web mode, dark and light, sidebar open and closed. Not checked: subagent tabs, Electron, saving a rounded theme through a restarted server. PR #105.
- 2026-12-17: Slim inline tool calls (user: tool calls looked bulky). Each call is one muted line like a thought (`tool-call-entry.tsx`: tool name or icon, title, chevron; status only while running or failed; paths relative to the folder); a bordered card only while it waits for permission. A run of calls with the thoughts next to it (`groupToolCalls`) shows its entries one by one with a left rule while it goes on, and folds into "Ran 3 commands, read 1 file" with a rule under it once text follows or the reply ends (`live` in `tool-group.tsx`, grid-rows fold animation, "N failed" in red). Verified with Claude Code on the dev server: live run and fold, open run and call output, dark and light, no console errors; typecheck and eslint. Not checked: a permission card inside a run, Kiro, the subagent panel. PR #104.
- 2026-12-17: Status bar (user): a full-width bar at the bottom of the window (`components/status-bar.tsx`) with the branch picker, the changes chip and the files chip on the left; on the right the context use (ring + "Context N%"), the agent's icon and the plan limit as a meter at the edge (always shown, amber with the reset time from 80 %, red when reached; `highestLimit` in `lib/quota.ts`). Only the plan button stays above the prompt. Verified: typecheck, eslint, screenshots light and dark, new and open conversation, branch list opens upward, no console errors; not checked in Electron or a Kiro session. PR #103.
- 2026-12-17: Smoother chat motion (user: messages and tool calls appeared "aggressively"). Items that arrive live rise and fade in (`.chat-enter`, 220 ms; not for a replayed history), reply text is revealed at a steady pace (`lib/use-smooth-text.ts`; Claude Code sent a 2,900-character reply in one chunk, now shown over about 1.2 s), and the follow scroll glides to the end (`followEnd` in `App.tsx`). All off with reduced motion. Verified in web mode with Claude Code: frame log of scroll and text, no console errors, typecheck and eslint. PR #102.
- 2026-12-17: Claude agent icon is now the svgl `@svgl/claude-ai` starburst (user asked for "claude-icon"; svgl has no `claude`, only `claude-ai` and `claude-code`) in `components/agent-icon.tsx`. Verified: typecheck, eslint, screenshot of sidebar and agent card.
- 2026-12-17: GitHub repo renamed `hampusgrimskar/myCode` to `hampusgrimskar/tango` (user); remote and `homepage` in `scripts/package.mjs` updated. GitHub redirects the old URL. The local folder is still `~/repos/myCode`.
- 2026-12-17: Rebrand MyCode to Tango with the Aurora kit (user; [#99](https://github.com/hampusgrimskar/myCode/pull/99)). Names in UI, prompts, docs, packages `@tango/*`, `TANGO_*` env vars, `<tango-context>` tag (old tag still hidden in history and search). `~/.my-code` is copied to `~/.tango` on first start (`server/src/data-dir.ts`), localStorage keys and Electron's `Local Storage` copied too. Kit logo (`components/logo.tsx`), favicon and manifest, desktop icons (png, icns, ico, Linux 16-512 px in `desktop/assets/linux/`), `TangoSpinner` for agent work, violet and ink theme tokens, README header. Verified: build, typecheck, lint, 210 of 211 tests (the fork test fails on master too), light and dark screenshots, user installed the .deb and sees the icon. Not seen: the spinner running.
- 2026-12-16: Files written by scripts show in the Files panel (user): a watcher for the session's folder and a ```files block from the agent for the rest; prompt notes split into `behaviour.md`, `files-note.md` and `interactive-replies.md`. 208 tests (one known flaky); tracking checked with real Claude Code, not with Kiro. PR #95.
- 2026-12-16: Syntax highlighting runs in a Web Worker (user: a 97 KB Java file in a commit was not coloured because of the 60,000 character limit). `lib/highlight.worker.ts` loads Shiki and the grammars and tokenizes 1,000 lines at a time, each chunk continuing from the previous one's grammar state, and posts each chunk back; `highlight()` in `lib/highlight.ts` talks to it (`highlight-protocol.ts`, language names in `highlight-languages.ts`) and takes an `AbortSignal`; `use-highlight.ts` shows partial results (`code` = the part covered), so the rest of a large file is plain until its chunk arrives. Limit raised to 1,000,000 characters; lines over 20,000 characters stay plain. Typecheck and eslint clean, build emits the worker; measured in the dev app: the 97,477 character file took 81 ms in 3 chunks. Not checked: the Electron window, the packaged app, a diff edited while a large file is being coloured (the tail past line 1,000 is plain until the new chunks arrive), CRLF files (still not coloured: `tokensFor` compares text with `\r` removed).
- 2026-12-15: Removed the Review tab (user: reviewing in Commit is easier). The Git panel opens on Commit; `review-panel.tsx`, `reviewDiffs` and `requestReviewDiff` are gone (the server still answers `get_diff` with a `repo`, unused). `change-origin.ts` stays for the Files panel. The repo picker (`RepoSelect`, shown with 2+ repos) moved to the left of the tabs, 10rem wide with a divider, so the tabs keep their place across repos; its tooltip shows the full path. 199 server tests; typecheck, lint, build clean. Not checked in the running app. "Write message" is now "Generate message" (wand-sparkles icon); it and Stash are muted grey like the model picker. The Git panel tabs are icons with their counts and a tooltip (commit, clock, box); below a 520px panel width (container query on the header) the picker is 7rem. History: a click on a commit replaces the graph with the commit (its row with a close button, the full message from `commit_files.message` (`git log -1 --format=%B`), the full hash, then files and diffs on the rest of the height); close returns to the graph at its scroll position. The draggable list/commit split (`my-code.historySplit`) is removed. The file list above a diff has a drag bar (`SplitHandle`, arrow keys too) in Commit (`my-code.commitFileList`, default 35%) and in History / Stash (`CommitView`, `my-code.commitViewFileList`, default 25%); it sets the list's maximum height, so a short list stays short. One-column diffs in Commit, History and Stash wrap long lines by default; a wrap toggle (`WrapToggle`, `my-code.diffWrap`) next to the side-by-side one turns it off (hidden in side by side, which always wraps). Narrower diff gutter (all diffs, edit preview too): the line number column fits the file's largest number plus 12px (`ch` units), the sign column 12px, the block checkbox column 20px (user tried 8 / 10 / 16px: too tight). Settings, General: "Code font size" 8–14 px (`codeSize` in settings.json, `my-code.code-size` locally, default 12) sets `--code-size` on the page; diffs (all, edit preview too) and code blocks in replies use it, the diff line height scales with it. PR #92.
- 2026-12-15: Git redesign for review and observability, and a Files panel (user; branch `feat/multi-repo-git`, user tested each step). Several repos per conversation: the folder's own, repos one or two levels under it (`findRepos`, no hidden folders or node_modules), repos of files that edit/delete/move tool calls changed, and repos of absolute paths in shell commands that have uncommitted changes (`server/src/command-paths.ts`: cd, git -C, arguments, redirections, `--opt=`, `~/`; no relative paths, globs, variables or system folders; at most 20); stored as `StoredSession.repos`. The Git panel's first tab is Review (`components/review-panel.tsx`): every changed file of every repo in one list, files folded (an overview), diffs lazy-loaded with 10 lines of context and wrapped lines, Viewed ticks (cleared when the file changes) with "N of M viewed" and a progress bar, and a turn tag per file (`lib/change-origin.ts`: the turn whose tool calls changed it, subagents included, or the turn during which polling saw it change; tooltip with the prompt and tools). Changes is renamed Commit; Commit, History and Stash work on one repo with a picker (`RepoSelect`, `select_repo`); "Commit…" per repo opens it. Above the prompt: the branch only for the folder's own repo; "+x −y" in green and red ("in N repos" when several), hover: per repo name, branch icon and branch, and "+x −y in N files" on a menu-coloured tooltip. Files panel (`components/files-panel.tsx`, right-bar button, Cmd/Ctrl+U, files icon with a count above the prompt): the files outside git the agent wrote (new / changed / deleted, turn tag, size) or read (folded), and pinned ones (`pin_file`, by path); a row shows the text (Markdown rendered, code highlighted, 512 KB, `get_file` only for files of the list); on hover mention in the prompt (`insert` prop of PromptInput), copy path, and in the desktop app open / show in Finder (`open-path`, `show-item-in-folder` IPC, existing absolute files only). Stored as `StoredSession.files`. Auto-open: Git after repo changes in a reply, Files after files written outside git. 199 server tests; build, lint, typecheck clean. Checked in the dev app and with real Kiro (temp folder outside git: read, write tool, shell heredoc). Not checked: dark theme for most of it, two repos with changes at once, the Electron window and its Open / Show in Finder buttons, the pin form, mention. PR #91.
- 2026-12-15: Folder picker uses the system's folder dialog in the desktop app (preload `desktop/src/preload.cts` exposes `window.myCodeDesktop.pickDirectory`, main process `pick-directory` IPC); the browser keeps the custom dialog. `scripts/package.mjs` copies `preload.cjs`. Build, typecheck and lint pass; checked by the user in Electron.
- 2026-12-15: Keybinds tab in the settings (user): the keys of Search, the Git, Terminal, Outline and Subagents panels and the light/dark switch can be changed. `lib/keybinds.ts` holds the actions, defaults (changed the same day, user: Cmd on macOS, Ctrl elsewhere, plus K search, G git, J terminal, B outline, I subagents; D for the theme), the key text ("Ctrl+Shift+KeyG": modifiers then the key's `code`, so layout-independent; "" = no key) and `actionForEvent`; it replaces `lib/panel-shortcuts.ts` and `lib/search-shortcut.ts`. Stored as `keybinds` in settings.json (only what differs from the default; server `settings-store.ts` keeps string values). `components/keybind-settings.tsx`: click a key, press the new one; Esc cancels, Backspace removes the key, a reset arrow shows for changed keys; refused with a message when another action has it, or when it is a plain key other than a letter, digit or function key. While recording, no action runs. App's capture handler, the right bar tooltips, the search box hint and the theme provider (the `d` handler) read the keys; a plain key is still ignored in fields. 188 server tests (the settings test covers keybinds); web build, lint, `tsc -p tsconfig.app.json` clean. Checked in the built app on a second server (:3056): the tab, a conflict message, Esc, a new Search key opening the box while the old one does not, a new Terminal key, Backspace and reset, values in settings.json, no console errors. Not checked: the Electron window, a key held down with Alt on macOS (types special characters in fields), non-US layouts (keys show with the US letter of their place), the dark theme, the theme key rebound to a modifier combination. PR #89.
- 2026-12-15: Global search (user): Cmd+K (Ctrl+K elsewhere; Ctrl+K stays free on macOS for the terminal) opens a search box (`components/search-palette.tsx`) with sessions (title, folder, branch, last reply), messages in sessions (snippet, highlighted match, who wrote it, number of messages), folders (switches the folder), branches of the open folder (switches), settings tabs and theme. Every typed word must match; arrows / Ctrl+N / Ctrl+P and Enter. Messages come from `GET /api/search?q=` (`server/src/search.ts`): reads the agents' own history of the stored sessions on each query, no index (Kiro V3 `~/.kiro/sessions/<folder>/<id>/messages.jsonl`, user text and "Say" messages, not reasoning; Kiro V2 `cli/<id>.jsonl`; Claude Code `~/.claude/projects/<folder>/<id>.jsonl`); MyCode's hidden notes are cut off, one hit per session, at most 30, 8 files at once, files over 100 MB skipped. Cmd+S was not used (user chose Cmd+K; the browser keeps it for Save); the key is set in the Keybinds tab. `AppSettings` is now controlled (`open`, `tab`), so the search opens it at a tab. 188 server tests (8 new); web build, lint, `tsc -p tsconfig.app.json` clean. Checked in the built app on a second server (:3055, own settings and sessions file): the box, the grouped results, Kiro messages found in the real history in about 0.12 s (15 stored Kiro sessions), Enter on "Settings: Models" opened that tab, no console errors. Not checked: Claude Code history with real data, the Electron window, light and dark both (light only), a very large history, no search button (the key is the only way in). PR #89.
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

- **A project's own folder, and the linked folders' instructions per agent** (user, 2026-12-18, after tests with real Kiro V3 and Claude Code, scripts `.agent/linked-config*.mjs`, `kiro-linked-gaps.mjs`, `kiro-symlink-extra.mjs`): every project gets a folder of its own in the projects folder (`~/TangoProjects`); repos and folders are linked to it (extra folders), never used as its root, so Tango only writes in its own folders. Layout: `.tango/project.json`; `AGENTS.md` is the user's own notes and Tango never writes into it (many agents read that name); `.tango/linked-instructions.md` is generated, the linked folders' `AGENTS.md` and `CLAUDE.md` under headings `## AGENTS.md of <path>`; `CLAUDE.md` is generated with `@AGENTS.md` and `@.tango/linked-instructions.md`; `.claude/agents` and `.claude/commands` get symlinks to each linked folder's entries. Kiro needs nothing generated: from an extra folder it loads `AGENTS.md`, `.kiro/steering`, skills and `.kiro/agents` itself, at `session/new` and again at `session/load` (only its model's list of workspace folders is not updated: the folders note). Claude Code loads skills from extra folders but not `CLAUDE.md`/`AGENTS.md`, agents or commands. Both agents load config files symlinked into the project's `.kiro`/`.claude` (the config loader is not a file tool, so `workspace-escape` does not apply); Kiro's file tools refuse paths through a symlink in the workspace even when its target is an extra folder. Each agent reads only its own file names, so one layout works for all and switching a session's connector needs no change on disk; renaming files per connector was rejected (two sessions of different agents in one project at once, a crash midway, the folder opened outside Tango). Later agents get the merge their own way, untested: Codex by a generated `AGENTS.override.md` (your `AGENTS.md` plus the merge; Codex reads it instead of `AGENTS.md`), Gemini CLI by `context.fileName` in a generated `.gemini/settings.json`. Revisit if an agent leaves no route but `AGENTS.md`: then the merge goes into `AGENTS.md` and Kiro reads the repos' rules twice (tokens only).
- **Projects use extra folders, not symlinks** (user, 2026-12-18, after a test in `/tmp/tango-symlink-test`): Kiro's built-in `kiro-scope:workspace-escape` rule blocks any file tool on a path through a symlink that leaves the workspace, even with the tools and the workspace trusted, and no permission rule overrides it. Claude Code refuses it from the command line without `--add-dir` and asks once over ACP. Both take ACP `additionalDirectories` in `session/new` (Kiro V3 accepts it without announcing it in its capabilities): with the real folder passed, Kiro edited a file there after asking once, Claude Code without asking. So a project is a root folder plus extra folders by their real paths, kept in `~/.tango/projects.json`; nothing is added to the user's repos or folders (user's requirement). Git worktrees were tested too and work, but only for repos. A recursive `fs.watch` on a folder does not see writes behind its symlinks; one watcher per folder does.

- **Transcripts as gzip files, one per session** (user, 2026-12-18): Tango keeps its own copy of each session's history in `~/.tango/transcripts/` to show it at once when a session opens, while the agent loads in the background (not started only on send: the first message would wait instead). Plain gzip JSON per session, not SQLite: Tango reads and writes one whole transcript at a time, SQLite does not compress by default, and it would need a native module or `node:sqlite` in Electron. Tool output capped (about 20 KB per call). Measured: Kiro's `messages.jsonl` median 4 KB, largest 13 MB, 430 sessions.
- **Tabs belong to their session, terminals too** (user, 2026-12-18: "tabs dont seem to be unique to their session"): each session keeps its own tabs and layout in memory (`tabsBySession` in `App.tsx`, keyed by connector and session id; a new conversation keys on its number until it has a session). Terminals stay mounted while another session is on screen, so their shells keep running; a terminal starts in the folder of its session (`Tab.cwd`). This supersedes "terminals belong to the window" in the tabs step 1 decision. Not kept across a page reload.
- **The repo is called `tango`, not `tango-ide`** (user, 2026-12-17): it matches the app, package and data folder names; Tango has no editor.
- **Old data is copied, not moved, on the rename to Tango** (2026-12-17): an installed MyCode can
  run next to Tango and keeps using `~/.my-code` (moving it broke the running app once). Only
  Electron's `Local Storage` folder is copied, not the whole profile: its lock files would make
  Tango think it already runs.
- **Brand spinner only for agent work** (2026-12-17): `TangoSpinner` (16px, the kit's minimum)
  where the agent works; git, search and other waits keep the plain `Spinner`.
- **Light mode primary is violet `#7C3AED`, dark mode `#8B5CF6`** (2026-12-17): white text on
  `#8B5CF6` is about 4.2:1, under 4.5:1; the logo keeps the kit colors.

- **No Review tab** (user, 2026-12-15, after trying it): reviewing in Commit is easier, one repo
  at a time with the file list visible beside the open diff. Review (all repos in one list, Viewed
  ticks, turn tags) was removed; nothing of it moved into Commit.
- **Git panel tabs are icons** (user, 2026-12-15, after seeing them in a narrow panel): commit, clock and box icons with the count beside them and the name in a tooltip.
- **Git and files are two panels** (user, 2026-12-15): the Git panel is for repos only (Commit /
  History / Stash per repo); files outside git are in the
  Files panel, without diffs (user: for docs work, seeing the files matters, not diffs). Files in
  a repo are not listed in the Files panel (user changed their mind after trying a Diff in Git link).
- **Above the prompt** (user): the branch only for the folder's own repo; "+x −y" in green and
  red without an icon; a files icon with a count for files written outside git.
- **How files outside git are found** (user, 2026-12-16; replaces leaving out an agent's own list):
  tool calls and shell command paths; `fs.watch` on the session's folder and the folders under it
  while a reply runs (at most 500, no hidden ones or node_modules; a save by the user meanwhile is
  listed too); and, for everything else, a ```files block the agent is asked for in a note on every
  prompt (`reply-files.ts`). Listed paths are only where to look: modified during the reply =
  written, existing = read, missing = dropped. Checked with real Claude Code; not with Kiro.
  Still no folder snapshots (too slow for e.g. ~/Documents). strace was discussed and not chosen.
Record decisions here so they are not re-discussed. Include the reason.

- **Prompt notes are Markdown files in `server/prompts/`** (user, 2026-12-16): `behaviour.md` (writing rules, shell descriptions, mermaid / html blocks) and `files-note.md` go with every prompt except slash commands, `interactive-replies.md` only while Interactive replies is on.
- **Third-party credit lives in the source comment only** (2026-12-14, user): the pstack writing rules carry their credit and full MIT text in the leading comment of `server/prompts/behaviour.md`; no `THIRD_PARTY_NOTICES.md`. MIT only needs the notice with the copied text, and tsc keeps the comment in `server/dist`, so the packaged app has it too.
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
- **"Generate message" is a chat request in the real session** (knows its context; hidden behind a one-line note). Rejected: throwaway session (no context, Claude leaves session files), `session/fork` (Kiro 3.10.1 never answers), `session/load` in a second process (read-only).
- **Panel commits are told to the agent** via a hidden `<my-code-context>` note in its next prompt, once, only for the session open at the commit.
- **Pull / push icons are plain arrows (↓ behind, ↑ ahead, with the counts)**: the same as VS Code and JetBrains show. Tried and rejected by the user: Lucide arrow-with-dot, Codicons `repo-pull`/`repo-push` (arrows of different length and height look misaligned) and Octicons `repo-pull`/`repo-push` (arrows point in different directions).
- **Fetch is manual** (user): only the fetch button and pull look at the remote; no background fetch, since it touches the network and can hang or fail on credentials. Remote branches shown are those from the last fetch.
- **Terminal = real PTY via `node-pty`** (user: yes to the native module): full terminal behaviour (vim, `git rebase -i`, password prompts). It is N-API with prebuilds, so it loads in Electron without a rebuild. The shell is the user's `$SHELL` as a login shell; `/term` has the same local-origin + token protection as `/ws`, no extra folder restrictions (the app runs locally only).
- **No message broker (Kafka etc.)** for concurrency: one local Node process, nothing has to survive a restart; plain promise queues per lane (agent, git, later per session) and AbortController do it.
- **Background sessions stay alive only while busy** (replying or waiting for a permission answer); an idle one is closed when left and reopened with `session/load` (fewer agent processes; proposed, not objected to). Git writes (commit, stash, branch switch, pull) stay locked while the reply on screen runs.
- **Subagents are shown inline** (a card where they start) with the right panel as the detail view, not a separate list tab: it keeps cause and effect together (agreed with the user).
- **Kiro's built-in slash commands are not offered** beyond `/compact` (user: "we dont need any of them for now"). Over ACP they are separate methods (`_kiro/session/recap`, ...), not in `available_commands_update`; the rest is TUI-only or covered by MyCode's own UI.
- **Plan limits only for Claude Code** (user): its adapter offers ACP `quota/status`; Kiro V3 has no such method, and asking Kiro's V2 engine was judged too unofficial for now.
- **Tabs above the chat and the right pane, step 1** (user, 2026-12-17; split view is step 2): "Chat" is pinned first; Git, Files, Outline, each subagent and each terminal open as tabs. Each tab takes the whole view right of the sessions panel, prompt included (user: "each tab to take up the full view"); the Chat tab brings the conversation back. So nothing opens by itself any more (the Git tab used to open beside the chat on the agent's first change), and the docked side-by-side pane with its resize handle is gone; split view is step 2. The tabs sit in the header row, always there (user: "visible from the start"): logo, then the sessions toggle (right of the logo; tried at the panel's right edge above New session, user preferred it by the logo), then the tabs (with the sessions panel open they start where the chat does, outside the panel; closed, right after the toggle). The folder picker moved to the left end of the status bar, before the branch, showing the folder's name (full path on hover); a new conversation still has the full picker under the agent cards. The chat tab carries the session's agent icon and name (double click renames); the breadcrumb is gone (`session-title.tsx` deleted) and not moved to the status bar, since the name is in the tab and the folder in the picker (user agreed). Terminals belong to the window and keep their shells when another conversation opens; closing a terminal tab ends its shell. This supersedes the 2026-12-14 decisions that one panel replaces the messages and that the right bar holds the panel buttons: the bar's buttons and shortcuts now open or show a tab. Diffs as tabs of their own are a follow-up (see Next up).
- **A run of tool calls folds when text follows it** (user, 2026-12-17), not when the whole reply ends: the calls show while they run, the reply then reads cleanly. A failed call no longer opens its group by itself; the folded line says "N failed" in red.
- **Workspace and account state live in a full-width status bar at the bottom** (user, 2026-12-17; replaces the two entries below on the row above the prompt box): branch, changes, files outside git, plan limit and context use. Only things about the current reply (plan, notification prompt) stay above the prompt. Full width (under the sessions pane too) was chosen over a bar under the chat column only.
- **Context use sits at the right end of the row above the prompt box, next to the plan-limit warning** (superseded 2026-12-17 by the status bar; 2026-12-15, user; it was in the prompt bar before, by an earlier decision that it belongs to the session and model): that row's right end holds how much room is left, and the prompt bar holds what is set for the next message. The row now also shows when there is context usage. A click on the ring opens the prompt bar's settings dialog, whose open state is in `App.tsx`.
- `/api/image` answers 204 (not 404) when a named image does not exist: replies often name images that are not there, and each 404 would be a console error that agents take for a bug.
- **Choices as buttons through a note in every prompt, not a skill or an MCP tool** (user agreed, 2026-12-13): a skill would also apply in the terminal; Kiro keeps MCP tools behind tool search and agent configs with a `tools` list filter them out. The note is sent with every prompt so it stays in view in long sessions and after compaction; it is listed (and can be turned off) in the settings dialog.
- **Conversation overview in an Outline tab, not a rail beside the chat** (user, 2026-12-13): the rail made the chat look busy; the panel has room for the prompt text and the reply's first sentence. Alt+↑/↓ and the pinned prompt stay.
- **Command cards show the agent's description, the command when opened** (user, 2026-12-13): an obscure command line says little at a glance; "description with the command dim below" was the other option, "description, then command on one line" was rejected.
- **Keep the name MyCode** (user, 2026-12-13): fine for a personal tool. Revisit before sharing it publicly (the name is generic and hard to search). Renaming touches the repo and package names, the Electron app name, `~/.my-code`, the `my-code.*` localStorage keys and the `<my-code-context>` tag.
- **Work directly on `master` in the main folder, no extra worktrees** (user, 2026-12-14), also while another session works there: keep changes uncommitted until the user asks to commit.
- **The right panel replaces the messages, not the prompt, instead of squeezing the chat; the sessions pane is never collapsed for it** (user, 2026-12-14; a partial overlay and a full replace were tried first). Docked beside the chat only while the chat keeps 560 px. **The panel buttons stay in the right bar** (user chose this over moving them above the prompt and dropping "N changed": a toggle far from its panel in wide windows, a busier prompt row); keyboard shortcuts cover quick opening.
- **Fetch / pull / push live in the git panel header** (user agreed, 2026-12-14), not above the prompt; the branch picker moved to the status bar on 2026-12-17.
- **Discard asks with a second press on the same spot** ("Discard?" / "Delete?"), like Drop in the Stash tab, not a dialog.
- **Fork keeps the chosen turn and its reply** (2026-12-15, user asked for fork from a turn like T3 Code): the button sits under the turn, the fork opens at once in place of the original. Claude Code forks at ACP session cursors, Kiro at its message ids, which MyCode stores because Kiro sends them only live.
- **Kiro runs with `--agent-engine=v3`** (2026-12-15): plain `kiro-cli acp` started the V2 engine on this machine, which offers no `session/fork` (the earlier note that fork "never answers in 3.10.1" was V2); MyCode's stored Kiro sessions were already V3 (`sess_` ids). The V2 code paths in `acp-session.ts` stay.
- **The ACP client uses the SDK's `/unstable` entry point** (2026-12-15): the stable schema rejects `cursor_update`, which Claude Code's fork needs; the API is the same.
- **App settings in one dialog** (2026-12-15, user): theme, notifications and auto-approve moved from icon buttons into the dialog behind the cogwheel at the bottom left of the sessions pane, next to the new Models tab. "Interactive replies" stays in the prompt bar's settings dialog (not asked to move). The cogwheel sits at the bottom left of the sessions pane and is reachable only with the pane open: a Ctrl+, shortcut or a header cogwheel was offered and declined.
- **Model lists come from a cache with a Refresh button** (2026-12-15, user chose it over starting every agent when the tab opens): Kiro takes seconds to start, and agents are only started when asked. Favourite models are per agent, because Kiro and Claude Code use different ids for the same model.
- **App settings live in `~/.my-code/settings.json`, layout in `localStorage`** (2026-12-15, user chose the app settings only): the file is shared by the browser, the dev app and the installed app; the UI owns the values, the server only stores them, and `localStorage` is a copy for a fast start. Last model and effort per agent are not stored (offered, not chosen).
