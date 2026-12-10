# Agent instructions

## Start here: BACKLOG.md

`BACKLOG.md` holds the project state, the task in progress, what's next and past decisions.
Assume you have no memory of earlier sessions; the backlog is the memory.

1. **At the start of a session**, read `BACKLOG.md` before doing anything else.
   - If a task is under "In progress", continue from its "Next step" unless the user asks for
     something else.
   - Otherwise take the user's request; if there is none, propose the top item from "Next up".
   - Do not re-open anything listed under "Decisions" unless the user asks.
2. **When you start a task**, move it to "In progress" using the template in the file.
3. **While working**, keep "Done so far" and "Next step" current after each meaningful step, so a
   new agent could take over if the session ends abruptly.
4. **When a task is finished**, move it to "Done" with the date and PR link, update
   "Current state" if the project changed, and add any new follow-up work to "Next up".
5. **When a decision is made** (by you or the user), add it to "Decisions" with the reason.
6. Update "Last updated". Keep entries short and factual; record what was verified, not
   assumptions. Commit `BACKLOG.md` together with the work it describes.

## Environment

- Node 24. If `node`/`npm` is not on PATH, prefix commands with `export PATH=$(ls -d ~/.nvm/versions/node/v24.*/bin | tail -1):$PATH;`.
- Run everything from the repo root.

## Seeing and driving the running app

Use the `playwright-cli` skill (`.kiro/skills/playwright-cli`). The CLI is installed locally, so
call it as `npx playwright cli <command>` instead of `playwright-cli <command>`.
Defaults live in `.playwright/cli.config.json` (headless Chromium, 1280x800).

### 1. Start the app in the background

```sh
node scripts/app.mjs start web       # Vite :5173 + backend :3001 (hot reload)
node scripts/app.mjs start desktop   # same, plus the Electron window with CDP on 127.0.0.1:9222
node scripts/app.mjs status
node scripts/app.mjs stop            # always stop when done
```

`start` returns once the app is ready and prints JSON. Logs: `.agent/logs/<mode>.log`.
Only one mode runs at a time.

The server requires an access token (stored in `~/.my-code/token`). The `url` printed by `start`
already contains it as `#token=...`; open that exact url. Do not paste the token into files,
commits or PR text.

### 2a. Browser mode

```sh
npx playwright cli open "<url from start>"     # e.g. http://localhost:5173/#token=...
npx playwright cli snapshot                    # accessibility tree with element refs (e1, e2, ...)
npx playwright cli click e9
npx playwright cli screenshot --filename=.agent/screenshots/<name>.png
npx playwright cli console                     # check for errors after changes
npx playwright cli close
```

### 2b. Desktop mode (the real Electron window)

```sh
npx playwright cli -s=desktop attach --cdp=http://127.0.0.1:9222
npx playwright cli -s=desktop snapshot
npx playwright cli -s=desktop screenshot --filename=.agent/screenshots/<name>.png
npx playwright cli -s=desktop detach           # leaves the app running; then `app.mjs stop`
```

### Rules

- Prefer `snapshot` for finding and checking elements; use `screenshot` when the visual result
  matters (layout, styling, dark mode), then open the PNG to look at it.
- Save screenshots under `.agent/screenshots/` (git-ignored). Never write output outside the repo.
- After a UI change: screenshot it, check `console` for errors, and state what you verified.
- Press `d` in the page to toggle dark mode.
