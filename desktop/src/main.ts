import { execFileSync } from "node:child_process"
import { cpSync, existsSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron"
import { loadOrCreateToken, copyOldDataDir, startServer, type RunningServer } from "@tango/server"

// Set by `npm run dev:desktop` so the window uses Vite's dev server (hot reload).
const devServerUrl = process.env.VITE_DEV_SERVER_URL

// Opt-in for agents/automation (see scripts/app.mjs): expose the Chrome DevTools
// Protocol so Playwright can attach to the app window. Chromium binds it to
// 127.0.0.1 only, but any local process can then fully control the app, so this
// is never enabled unless the variable is set.
const remoteDebuggingPort = process.env.TANGO_REMOTE_DEBUGGING_PORT
if (remoteDebuggingPort) {
  app.commandLine.appendSwitch("remote-debugging-port", remoteDebuggingPort)
  app.commandLine.appendSwitch("remote-debugging-address", "127.0.0.1")
}

// Electron keeps the page's storage (panel widths, the token) in a folder named after the app.
// Before the rename to Tango that folder had the old name: copy its localStorage over, once,
// before Electron opens the new folder. Only that: an installed MyCode may still run, and its
// profile has lock files that would make this app think it is already running.
const oldUserData = path.join(app.getPath("appData"), app.isPackaged ? "MyCode" : "@my-code/desktop")
const oldLocalStorage = path.join(oldUserData, "Local Storage")
if (existsSync(oldLocalStorage) && !existsSync(app.getPath("userData"))) {
  cpSync(oldLocalStorage, path.join(app.getPath("userData"), "Local Storage"), { recursive: true })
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

// One icon on every system (taskbar, window, dock): the logo on its own rounded plate. macOS
// does not add a plate to an icon set at run time, so it is part of the picture.
function iconPath() {
  return path.resolve(import.meta.dirname, "../assets/icon.png")
}

async function createWindow(url: string) {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: "Tango",
    icon: iconPath(),
    webPreferences: {
      preload: path.resolve(import.meta.dirname, "preload.cjs"),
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
  // macOS: the default menu, except that Cmd+W is left to the page, which closes the current tab
  // with it (web/src/lib/keybinds.ts); the window closes with Cmd+Shift+W.
  else {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: "appMenu" },
        { label: "File", submenu: [{ role: "close", accelerator: "CmdOrCtrl+Shift+W" }] },
        { role: "editMenu" },
        { role: "viewMenu" },
        { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }, { type: "separator" }, { role: "front" }] },
      ])
    )
  }

  // The folder picker uses the system's own dialog in the desktop app.
  ipcMain.handle("pick-directory", async (event, defaultPath: unknown) => {
    const options: Electron.OpenDialogOptions = {
      properties: ["openDirectory"],
      ...(typeof defaultPath === "string" ? { defaultPath } : {}),
    }
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  // The Files panel: a file of the conversation in its default app, or in Finder. Absolute paths
  // of existing files only (the page cannot name a URL or a program to run).
  const existingFile = (file: unknown) =>
    typeof file === "string" && path.isAbsolute(file) && existsSync(file) && statSync(file).isFile() ? file : null
  ipcMain.handle("open-path", async (_event, file: unknown) => {
    const target = existingFile(file)
    return target ? shell.openPath(target) : "Not an existing file"
  })
  ipcMain.handle("show-item-in-folder", (_event, file: unknown) => {
    const target = existingFile(file)
    if (target) shell.showItemInFolder(target)
  })

  // The backend runs inside the Electron main process.
  // Dev: fixed port 3001, which Vite proxies /api and /ws to.
  // Otherwise: also serving the built web UI (see startAppServer for the port).
  if (app.isPackaged) useShellPath()
  copyOldDataDir()
  const token = await loadOrCreateToken()
  server = devServerUrl ? await startServer({ port: 3001, token }) : await startAppServer(token)

  // The UI reads the token from the URL fragment (never sent to the server in requests).
  const url = `${devServerUrl ?? server.url}/#token=${token}`
  await createWindow(url)
  app.dock?.setIcon(iconPath())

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
