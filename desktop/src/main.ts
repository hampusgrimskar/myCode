import path from "node:path"
import { app, BrowserWindow, shell } from "electron"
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

async function createWindow(url: string) {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: "my-code",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  // Open external links in the default browser instead of inside the app.
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//.test(target)) void shell.openExternal(target)
    return { action: "deny" }
  })

  await win.loadURL(url)
}

app.whenReady().then(async () => {
  // The backend runs inside the Electron main process.
  // Dev: fixed port 3001, which Vite proxies /api and /ws to.
  // Prod: random free port, also serving the built web UI.
  const token = await loadOrCreateToken()
  server = devServerUrl
    ? await startServer({ port: 3001, token })
    : await startServer({
        port: 0,
        staticDir: path.resolve(import.meta.dirname, "../../web/dist"),
        token,
      })

  // The UI reads the token from the URL fragment (never sent to the server in requests).
  const url = `${devServerUrl ?? server.url}/#token=${token}`
  await createWindow(url)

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
