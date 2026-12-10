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
import { SessionFolders } from "./session-folders.js"
import { DEFAULT_CONNECTORS, type Connector } from "./connectors.js"
import { DirectoryError, listDirectories } from "./dirs.js"

export { DEFAULT_CONNECTORS, type Connector } from "./connectors.js"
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
  /** Where the folders of moved sessions are kept. Defaults to ~/.my-code/session-folders.json. */
  sessionFoldersFile?: string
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
        const requested = new URL(req.url ?? "/", "http://localhost").searchParams.get("path")
        listDirectories(requested ?? cwd).then(
          (listing) => sendJson(res, 200, listing),
          (error: unknown) =>
            error instanceof DirectoryError
              ? sendJson(res, 400, { error: error.message })
              : sendJson(res, 500, { error: "Internal error" })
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

  const wss = new WebSocketServer({
    server,
    path: "/ws",
    verifyClient: ({ origin, req }: { origin: string | undefined; req: IncomingMessage }) =>
      isLocalOrigin(origin) &&
      tokenMatches(
        expectedToken,
        new URL(req.url ?? "/", "http://localhost").searchParams.get("token")
      ),
  })

  const sessionFolders = new SessionFolders(options.sessionFoldersFile)
  wss.on("connection", (socket) => {
    handleAgentSocket(socket, { connectors, cwd, sessionFolders })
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
        for (const client of wss.clients) client.terminate()
        wss.close()
        server.close(() => resolve())
      }),
  }
}
