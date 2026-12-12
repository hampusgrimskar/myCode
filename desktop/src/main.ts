import { execFileSync } from "node:child_process"
import os from "node:os"
import path from "node:path"
import { app, BrowserWindow, Menu, nativeTheme, shell } from "electron"
import { loadOrCreateToken, startServer, type RunningServer } from "@my-code/server"

// Set by `npm run dev:desktop` so the window uses Vite's dev server (hot reload).
const devServerUrl = process.env.VITE_DEV_SERVER_URL

// Opt-in for agents/automation (see scripts/app.mjs): expose the Chrome DevTools
// Protocol so Playwright can attach to the app window. Chromium binds it to
// 127.0.0.1 only, but any local process can then fully control the app, so this
// is never enabled unless the variable is set.
const remoteDebuggingPort = process.env.MY_CODE_REMOTE_DEBUGGING_PORT
if (remoteDebuggingPort) {
  app.commandLine.appendSwitch("remote-debugging-port", remoteDebuggingPort)
  app.commandLine.appendSwitch("remote-debugging-address", "127.0.0.1")
}

let server: RunningServer | undefined

/**
 * The installed app keeps one port, so its page keeps one origin and with it what it stores
 * (theme, last agent, panel widths). If the port is taken, any free one is used.
 */
const APP_PORT = 41730

/**
 * An app started from a launcher or the Dock gets a minimal PATH, without the folders where
 * agents like `kiro-cli` and tools like `node` live: take the PATH of the user's login shell.
 */
function useShellPath() {
  if (process.platform === "win32") return
  try {
    const shellPath = process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash")
    const output = execFileSync(shellPath, ["-ilc", 'printf "__PATH__%s__PATH__" "$PATH"'], {
      encoding: "utf8",
      timeout: 5000,
      stdio: ["ignore", "pipe", "ignore"],
    })
    const found = /__PATH__(.*)__PATH__/.exec(output)?.[1]
    if (found) process.env.PATH = found
  } catch {
    // Keep the PATH the app got.
  }
}

async function startAppServer(token: string) {
  const options = {
    staticDir: path.resolve(import.meta.dirname, "../../web/dist"),
    token,
    // An installed app has no folder it was started in.
    ...(app.isPackaged ? { cwd: os.homedir() } : {}),
  }
  if (!app.isPackaged) return startServer({ ...options, port: 0 })
  return startServer({ ...options, port: APP_PORT }).catch(() => startServer({ ...options, port: 0 }))
}

// The black icon on light desktops, the white one on dark ones (taskbar, window, dock).
function iconPath() {
  const variant = nativeTheme.shouldUseDarkColors ? "white" : "black"
  return path.resolve(import.meta.dirname, `../assets/icon-${variant}.png`)
}

function updateIcons() {
  const icon = iconPath()
  for (const win of BrowserWindow.getAllWindows()) win.setIcon(icon)
  // macOS takes the window icon from the app bundle; set the dock icon instead.
  app.dock?.setIcon(icon)
}

async function createWindow(url: string) {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: "MyCode",
    icon: iconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  // Without the menu (see whenReady) there is no DevTools shortcut; keep one in dev.
  if (!app.isPackaged) {
    win.webContents.on("before-input-event", (event, input) => {
      const toggle =
        input.type === "keyDown" &&
        (input.key === "F12" || (input.control && input.shift && input.key.toLowerCase() === "i"))
      if (toggle) {
        win.webContents.toggleDevTools()
        event.preventDefault()
      }
    })
  }

  // Open external links in the default browser instead of inside the app.
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//.test(target)) void shell.openExternal(target)
    return { action: "deny" }
  })

  await win.loadURL(url)
}

// A second start of the installed app shows the window of the first.
if (app.isPackaged) {
  if (!app.requestSingleInstanceLock()) app.quit()
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
}

app.whenReady().then(async () => {
  // Electron's default menu (File, Edit, View, Window) is drawn inside the window on Linux and
  // Windows; the app has no use for it. macOS keeps it: it lives in the system menu bar and
  // carries Cmd+C/V/Q there. Copy and paste work without it elsewhere.
  if (process.platform !== "darwin") Menu.setApplicationMenu(null)

  // The backend runs inside the Electron main process.
  // Dev: fixed port 3001, which Vite proxies /api and /ws to.
  // Otherwise: also serving the built web UI (see startAppServer for the port).
  if (app.isPackaged) useShellPath()
  const token = await loadOrCreateToken()
  server = devServerUrl ? await startServer({ port: 3001, token }) : await startAppServer(token)

  // The UI reads the token from the URL fragment (never sent to the server in requests).
  const url = `${devServerUrl ?? server.url}/#token=${token}`
  await createWindow(url)
  app.dock?.setIcon(iconPath())
  nativeTheme.on("updated", updateIcons)

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow(url)
  })
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit()
})

app.on("before-quit", () => {
  void server?.close()
})
