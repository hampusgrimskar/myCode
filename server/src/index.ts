import { timingSafeEqual } from "node:crypto"
import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http"
import type { AddressInfo } from "node:net"
import path from "node:path"
import { WebSocketServer } from "ws"
import { handleAgentSocket } from "./agent-socket.js"
import { SessionStore } from "./session-store.js"
import { ChoiceCache, DEFAULT_AGENTS_FILE, DEFAULT_MODELS_FILE } from "./model-cache.js"
import { SettingsStore } from "./settings-store.js"
import { TranscriptStore } from "./transcript-store.js"
import { ProjectStore } from "./project-store.js"
import { handleTerminalSocket } from "./terminal.js"
import { DEFAULT_CONNECTORS, type Connector } from "./connectors.js"
import { DirectoryError, listDirectories, listFiles } from "./dirs.js"
import { sendImage } from "./images.js"
import { DEFAULT_HISTORY_ROOTS, searchContent, type HistoryRoots } from "./search.js"

export { DEFAULT_CONNECTORS, type Connector } from "./connectors.js"
export { DATA_DIR, copyOldDataDir } from "./data-dir.js"
export { DEFAULT_TOKEN_FILE, generateToken, loadOrCreateToken } from "./token.js"

export interface ServerOptions {
  /**
   * Secret required on /api/* (as `Authorization: Bearer <token>`, except /api/health) and on
   * /ws (as `?token=<token>`, because browsers cannot set headers on WebSockets).
   */
  token: string
  /** Port to listen on. Use 0 for a random free port. */
  port?: number
  /** Interface to bind. Defaults to loopback so the server is not reachable from the network. */
  host?: string
  /** Directory with the built web UI (web/dist). When omitted, only /api and /ws are served. */
  staticDir?: string
  /** Agents the UI can talk to. Defaults to DEFAULT_CONNECTORS. */
  connectors?: Connector[]
  /** Working directory agents are started in. Defaults to $INIT_CWD, then process.cwd(). */
  cwd?: string
  /** Where the sessions started in Tango are kept. Defaults to ~/.tango/sessions.json. */
  sessionsFile?: string
  /** Where each agent's model list is kept. Defaults to ~/.tango/models.json. */
  modelsFile?: string
  /** Where each agent's global agent configs are kept. Defaults to ~/.tango/agents.json. */
  agentsFile?: string
  /** Where agents are asked for their global agent configs. Defaults to the home folder. */
  homeDir?: string
  /** Where the app settings are kept. Defaults to ~/.tango/settings.json. */
  settingsFile?: string
  /** Where the sessions' transcripts are kept. Defaults to ~/.tango/transcripts. */
  transcriptsDir?: string
  /** Where the projects are kept, and where empty projects get their folder. Default ~/.tango. */
  projectsFile?: string
  projectsDir?: string
  /** Where the agents keep their session history, for searching it. Defaults to their own folders. */
  historyRoots?: Partial<HistoryRoots>
}

export interface RunningServer {
  port: number
  url: string
  close(): Promise<void>
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" })
  res.end(JSON.stringify(body))
}

async function serveStatic(
  staticDir: string,
  req: IncomingMessage,
  res: ServerResponse
) {
  const { pathname } = new URL(req.url ?? "/", "http://localhost")
  const root = path.resolve(staticDir)
  const requested = path.resolve(root, "." + decodeURIComponent(pathname))

  // Block path traversal outside the static directory.
  if (requested !== root && !requested.startsWith(root + path.sep)) {
    sendJson(res, 403, { error: "Forbidden" })
    return
  }

  let file = requested
  const info = await stat(file).catch(() => undefined)
  if (!info?.isFile()) {
    // SPA fallback: unknown routes render index.html.
    file = path.join(root, "index.html")
  }

  const type = MIME_TYPES[path.extname(file)] ?? "application/octet-stream"
  res.writeHead(200, { "Content-Type": type })
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res)
}

/** Only accept WebSocket connections from pages served on localhost. */
function isLocalOrigin(origin: string | undefined) {
  if (!origin) return true // non-browser clients (CLI tools) send no Origin
  try {
    const { hostname } = new URL(origin)
    return ["localhost", "127.0.0.1", "[::1]"].includes(hostname)
  } catch {
    return false
  }
}

/** Constant-time comparison, so the token cannot be guessed from response timing. */
function tokenMatches(expected: Buffer, given: string | null | undefined) {
  if (!given) return false
  const actual = Buffer.from(given)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function bearerToken(req: IncomingMessage) {
  const header = req.headers.authorization
  return header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined
}

export async function startServer(
  options: ServerOptions
): Promise<RunningServer> {
  const {
    port = 3001,
    host = "127.0.0.1",
    staticDir,
    token,
    connectors = DEFAULT_CONNECTORS,
    // INIT_CWD is where `npm run ...` was started (the repo root in dev).
    cwd = process.env.INIT_CWD ?? process.cwd(),
  } = options
  if (!token) throw new Error("startServer: a token is required")
  const expectedToken = Buffer.from(token)
  const historyRoots: HistoryRoots = { ...DEFAULT_HISTORY_ROOTS, ...options.historyRoots }

  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost")

    // Public, so readiness checks (scripts/app.mjs) work without the token. Reveals nothing.
    if (pathname === "/api/health") {
      sendJson(res, 200, { status: "ok" })
      return
    }
    if (pathname.startsWith("/api/")) {
      if (!tokenMatches(expectedToken, bearerToken(req))) {
        sendJson(res, 401, { error: "Unauthorized" })
        return
      }
      if (pathname === "/api/dirs" && req.method === "GET") {
        const params = new URL(req.url ?? "/", "http://localhost").searchParams
        // repos=1: also the repositories under it (the trust prompt of a project's folder).
        listDirectories(params.get("path") ?? cwd, { repos: params.get("repos") === "1" }).then(
          (listing) => sendJson(res, 200, listing),
          (error: unknown) =>
            error instanceof DirectoryError
              ? sendJson(res, 400, { error: error.message })
              : sendJson(res, 500, { error: "Internal error" })
        )
        return
      }
      if (pathname === "/api/files" && req.method === "GET") {
        const requested = new URL(req.url ?? "/", "http://localhost").searchParams.get("path")
        listFiles(requested ?? cwd).then(
          (files) => sendJson(res, 200, { files }),
          (error: unknown) =>
            error instanceof DirectoryError
              ? sendJson(res, 400, { error: error.message })
              : sendJson(res, 500, { error: "Internal error" })
        )
        return
      }
      // The messages of the stored sessions that contain `q` (read from the agents' history).
      if (pathname === "/api/search" && req.method === "GET") {
        const q = new URL(req.url ?? "/", "http://localhost").searchParams.get("q") ?? ""
        sessionStore
          .list()
          .then((sessions) => searchContent(sessions, q, historyRoots))
          .then(
            (hits) => sendJson(res, 200, { hits }),
            () => sendJson(res, 500, { error: "Internal error" })
          )
        return
      }
      // An image file an agent reply names: `path` absolute, "~/..." or relative to `base`.
      if (pathname === "/api/image" && req.method === "GET") {
        const params = new URL(req.url ?? "/", "http://localhost").searchParams
        sendImage(res, params.get("path") ?? "", params.get("base")).catch(() =>
          sendJson(res, 500, { error: "Internal error" })
        )
        return
      }
      sendJson(res, 404, { error: "Not found" })
      return
    }
    if (staticDir && (req.method === "GET" || req.method === "HEAD")) {
      serveStatic(staticDir, req, res).catch(() =>
        sendJson(res, 500, { error: "Internal error" })
      )
      return
    }
    sendJson(res, 404, { error: "Not found" })
  })

  // Two WebSocket endpoints on the one server: /ws (the agents) and /term (a shell). Both need a
  // local origin and the token, checked before the upgrade.
  const allowed = (req: IncomingMessage) =>
    isLocalOrigin(req.headers.origin) &&
    tokenMatches(expectedToken, new URL(req.url ?? "/", "http://localhost").searchParams.get("token"))
  const wss = new WebSocketServer({ noServer: true })
  const termWss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 })
  server.on("upgrade", (req, socket, head) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost")
    const target = pathname === "/ws" ? wss : pathname === "/term" ? termWss : null
    if (!target) {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n")
      socket.destroy()
      return
    }
    if (!allowed(req)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n")
      socket.destroy()
      return
    }
    target.handleUpgrade(req, socket, head, (client) => target.emit("connection", client, req))
  })

  const sessionStore = new SessionStore(options.sessionsFile)
  const modelCache = new ChoiceCache(options.modelsFile ?? DEFAULT_MODELS_FILE)
  const agentCache = new ChoiceCache(options.agentsFile ?? DEFAULT_AGENTS_FILE)
  const settingsStore = new SettingsStore(options.settingsFile)
  const transcriptStore = new TranscriptStore(options.transcriptsDir)
  const projectStore = new ProjectStore(options.projectsFile, options.projectsDir)
  wss.on("connection", (socket) => {
    handleAgentSocket(socket, {
      connectors,
      cwd,
      sessionStore,
      modelCache,
      agentCache,
      settingsStore,
      transcriptStore,
      projectStore,
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
    })
  })
  termWss.on("connection", (socket) => {
    handleTerminalSocket(socket, { cwd })
  })

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, host, () => resolve())
  })

  const actualPort = (server.address() as AddressInfo).port

  return {
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close: () =>
      new Promise((resolve) => {
        for (const client of [...wss.clients, ...termWss.clients]) client.terminate()
        wss.close()
        termWss.close()
        server.close(() => resolve())
      }),
  }
}
