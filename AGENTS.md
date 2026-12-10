# Agent instructions

## Environment

- Node 24. If `node`/`npm` is not on PATH, prefix commands with `export PATH=~/.nvm/versions/node/v24.15.0/bin:$PATH;`.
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

### 2a. Browser mode

```sh
npx playwright cli open http://localhost:5173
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
