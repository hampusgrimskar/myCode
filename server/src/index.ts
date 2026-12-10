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

export interface ServerOptions {
  /** Port to listen on. Use 0 for a random free port. */
  port?: number
  /** Interface to bind. Defaults to loopback so the server is not reachable from the network. */
  host?: string
  /** Directory with the built web UI (web/dist). When omitted, only /api and /ws are served. */
  staticDir?: string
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

export async function startServer(
  options: ServerOptions = {}
): Promise<RunningServer> {
  const { port = 3001, host = "127.0.0.1", staticDir } = options

  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost")

    if (pathname === "/api/health") {
      sendJson(res, 200, { status: "ok" })
      return
    }
    if (pathname.startsWith("/api/")) {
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
    verifyClient: ({ origin }: { origin: string | undefined }) =>
      isLocalOrigin(origin),
  })

  wss.on("connection", (socket) => {
    socket.send(JSON.stringify({ type: "hello" }))
    socket.on("message", (data) => {
      // Placeholder: echo messages back until agent handling is implemented.
      socket.send(JSON.stringify({ type: "echo", data: data.toString() }))
    })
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
