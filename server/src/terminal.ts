import { chmodSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import type { IPty } from "node-pty"
import * as pty from "node-pty"
import type { WebSocket } from "ws"
import { DirectoryError, resolveDirectory } from "./dirs.js"

/**
 * One terminal per connection: a shell in a pseudo-terminal, in a folder the UI names.
 *
 * UI → server:
 *   { type: "start", cols, rows, cwd }   start the shell (again: ends the running one first)
 *   { type: "input", data }              what the user typed
 *   { type: "resize", cols, rows }       the terminal was resized
 * Server → UI:
 *   { type: "started", cwd, shell }      the shell is running in cwd
 *   { type: "output", data }             what the shell printed
 *   { type: "exit", code }               the shell ended
 *   { type: "error", message }
 *
 * Whoever may connect may run anything the user could run: the connection is protected like the
 * agents' one (local origin and token), see index.ts.
 */

const MIN_SIZE = 2
const MAX_SIZE = 1000

const clamp = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(value)))
    : fallback

let helperChecked = false

/**
 * node-pty starts shells through a small helper program that npm unpacks without the right to
 * run it (macOS, Linux); make it executable once.
 */
function ensureSpawnHelper() {
  if (helperChecked || process.platform === "win32") return
  helperChecked = true
  try {
    const root = path.dirname(createRequire(import.meta.url).resolve("node-pty/package.json"))
    for (const dir of [`${process.platform}-${process.arch}`]) {
      const helper = path.join(root, "prebuilds", dir, "spawn-helper")
      if ((statSync(helper).mode & 0o111) === 0) chmodSync(helper, 0o755)
    }
  } catch {
    // Built from source, or already fine: node-pty reports a real problem when it starts.
  }
}

/** The shell to run: the user's own, else something that exists. */
function defaultShell() {
  if (process.platform === "win32") return process.env.COMSPEC ?? "powershell.exe"
  return process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash")
}

/** The server's environment without what `npm run` and this app put there. */
function shellEnvironment(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue
    if (key.startsWith("npm_") || key === "INIT_CWD" || key.startsWith("MY_CODE_")) continue
    env[key] = value
  }
  return { ...env, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "MyCode" }
}

export function handleTerminalSocket(socket: WebSocket, options: { cwd: string }) {
  let shell: IPty | null = null

  const send = (message: object) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message))
  }

  const stop = () => {
    const running = shell
    shell = null
    try {
      running?.kill()
    } catch {
      // already gone
    }
  }

  async function start(message: Record<string, unknown>) {
    stop()
    let cwd = options.cwd
    if (typeof message.cwd === "string" && message.cwd) {
      try {
        cwd = await resolveDirectory(message.cwd)
      } catch (error) {
        if (!(error instanceof DirectoryError)) throw error
        send({ type: "error", message: error.message })
        return
      }
    }
    ensureSpawnHelper()
    const file = defaultShell()
    let started: IPty
    try {
      started = pty.spawn(file, process.platform === "win32" ? [] : ["-l"], {
        name: "xterm-256color",
        cols: clamp(message.cols, 80),
        rows: clamp(message.rows, 24),
        cwd,
        env: shellEnvironment(),
        encoding: "utf8",
      })
    } catch (error) {
      send({ type: "error", message: `Could not start ${file}: ${error instanceof Error ? error.message : String(error)}` })
      return
    }
    shell = started
    started.onData((data) => {
      if (shell === started) send({ type: "output", data })
    })
    started.onExit(({ exitCode }) => {
      if (shell !== started) return // replaced by a newer shell
      shell = null
      send({ type: "exit", code: exitCode })
    })
    send({ type: "started", cwd, shell: path.basename(file) })
  }

  socket.on("message", (data) => {
    let message: Record<string, unknown>
    try {
      message = JSON.parse(data.toString())
    } catch {
      send({ type: "error", message: "Invalid JSON" })
      return
    }
    switch (message.type) {
      case "start":
        void start(message)
        break
      case "input":
        if (typeof message.data === "string") shell?.write(message.data)
        break
      case "resize":
        try {
          shell?.resize(clamp(message.cols, 80), clamp(message.rows, 24))
        } catch {
          // the shell just ended
        }
        break
    }
  })
  socket.on("close", stop)
  socket.on("error", stop)
}
