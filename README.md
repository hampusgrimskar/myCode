<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/kit-aurora/icons/github/readme-header-dark.png">
  <img alt="Tango" src="brand/kit-aurora/icons/github/readme-header-light.png" width="640">
</picture>

# Tango
UI for coding agents

Runs in the browser or as a desktop app (Electron), sharing one React + shadcn/ui frontend.

```
web/      React 19 + Vite + Tailwind 4 + shadcn/ui (Base UI, "nova" preset)
server/   Local Node backend: HTTP /api/* and WebSocket /ws (binds 127.0.0.1)
desktop/  Electron shell; starts the server in-process and opens the UI
```

## Requirements

Node 24 (`nvm use 24`).

Agents (pick one in the prompt bar):

- **Kiro CLI**: `kiro-cli` on the PATH, logged in.
- **Claude Code**: nothing to install; `npm install` brings the ACP adapter
  (`@agentclientprotocol/claude-agent-acp`) and the Claude CLI it runs. It uses your Claude
  Code login (`claude` → `/login`) or `ANTHROPIC_API_KEY`.

## Commands

Run from the repo root:

| Command | What it does |
|---|---|
| `npm install` | Install all workspaces |
| `npm run dev` | Browser dev: server on :3001 + Vite on http://localhost:5173 (proxies `/api`, `/ws`) |
| `npm run dev:desktop` | Desktop dev: Electron window loading the Vite dev server |
| `npm start` | Build, then serve the built UI + API on http://127.0.0.1:3001 |
| `npm run desktop` | Build, then launch the Electron app |
| `npm run build` / `lint` / `typecheck` | Build, lint or type-check all workspaces |
| `npm test` | Run the server tests (`node:test`) |

## Installable app

`npm run package` builds the app for the system it runs on, into `out/release/`: an AppImage and a
`.deb` on Linux, a `.dmg` on macOS. The "Desktop apps" workflow on GitHub (run by hand) builds
both. Claude Code is included; Kiro CLI has to be installed, and is found through your shell's PATH.

- **Linux:** `sudo apt install ./out/release/tango_*_amd64.deb`. On Ubuntu 24.04 the AppImage may
  refuse to start because of the sandbox restriction; prefer the `.deb`.
- **macOS:** open the `.dmg` and drag Tango to Applications. It is not notarized, so the first
  start has to be allowed in System Settings → Privacy & Security.

Tango was called MyCode before. Its first start copies `~/.my-code` (sessions, settings, token)
to `~/.tango` when `~/.tango` does not exist yet; the old folder stays. The new app installs next to
the old one, so remove MyCode yourself: `sudo apt remove my-code` on Linux, or drag MyCode from
Applications to the Trash on macOS.

The logos, icons and colors come from the Aurora brand kit in `brand/kit-aurora/` (see its README).

## Access token

The server only accepts `/api/*` and `/ws` requests that carry a secret token, so other web pages
and programs cannot use it. The token is created on first start in `~/.tango/token` (readable
only by you); delete the file to rotate it. In browser mode, open the link the server prints on
startup (`Open http://...#token=...`); the UI stores the token and removes it from the address bar.
The desktop app passes it to its window automatically.

## Adding shadcn/ui components

```sh
cd web
npx shadcn@latest add card dialog
```

Components land in `web/src/components/ui/` and are imported via `@/components/ui/...`.

## Agent access to the running app

Agents start the app with `node scripts/app.mjs start web|desktop` and drive it with the
Playwright CLI (`npx playwright cli ...`): snapshots, clicks and screenshots, in the browser or
attached to the Electron window. See [AGENTS.md](AGENTS.md). One-time setup on a new machine:

```sh
npx playwright install chromium
```
