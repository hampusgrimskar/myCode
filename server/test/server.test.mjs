// Tests run against the compiled output (dist/), so `npm test` builds first.
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import WebSocket from "ws"
import { loadOrCreateToken, startServer } from "../dist/index.js"

const TOKEN = "test-token-0123456789"

/** Resolves with the first message, or rejects with the handshake error. */
function connect(url, origin) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, origin ? { origin } : {})
    socket.once("message", (data) => {
      socket.close()
      resolve(JSON.parse(data.toString()))
    })
    socket.once("error", reject)
  })
}

describe("auth", () => {
  let server
  before(async () => {
    server = await startServer({ port: 0, token: TOKEN })
  })
  after(() => server.close())

  test("/api/health is public", async () => {
    const res = await fetch(`${server.url}/api/health`)
    assert.equal(res.status, 200)
  })

  test("/api/* without a token is rejected", async () => {
    const res = await fetch(`${server.url}/api/anything`)
    assert.equal(res.status, 401)
  })

  test("/api/* with a wrong token is rejected", async () => {
    const res = await fetch(`${server.url}/api/anything`, {
      headers: { Authorization: "Bearer wrong" },
    })
    assert.equal(res.status, 401)
  })

  test("/api/* with the token is accepted", async () => {
    const res = await fetch(`${server.url}/api/anything`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    })
    assert.equal(res.status, 404) // authorized; the route just does not exist
  })

  const wsUrl = (token) =>
    `${server.url.replace("http", "ws")}/ws${token ? `?token=${token}` : ""}`

  test("/api/files lists a folder's files for @ completion, without ignored ones", async () => {
    const folder = new URL("..", import.meta.url).pathname // server/
    const response = await fetch(`${server.url}/api/files?path=${encodeURIComponent(folder)}`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    })
    const { files } = await response.json()
    assert.ok(files.includes("src/index.ts"), JSON.stringify(files))
    assert.ok(!files.some((f) => f.startsWith("dist/") || f.includes("node_modules")))
  })

  test("/ws without a token is rejected", async () => {
    await assert.rejects(connect(wsUrl(), "http://localhost:5173"), /401/)
  })

  test("/ws with a wrong token is rejected", async () => {
    await assert.rejects(connect(wsUrl("wrong"), "http://localhost:5173"), /401/)
  })

  test("/ws with the token from a local page is accepted", async () => {
    const message = await connect(wsUrl(TOKEN), "http://localhost:5173")
    assert.equal(message.type, "hello")
    assert.deepEqual(message.connectors, [
      { id: "kiro", name: "Kiro CLI" },
      { id: "claude", name: "Claude Code" },
    ])
  })

  test("/ws with the token from a foreign page is rejected", async () => {
    await assert.rejects(connect(wsUrl(TOKEN), "https://evil.example"), /401/)
  })

  test("startServer refuses to start without a token", async () => {
    await assert.rejects(startServer({ port: 0, token: "" }), /token is required/)
  })
})

describe("loadOrCreateToken", () => {
  let dir
  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "my-code-token-"))
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("creates a private token file and reuses it", async () => {
    const file = path.join(dir, "nested", "token")
    const first = await loadOrCreateToken(file)
    assert.match(first, /^[A-Za-z0-9_-]{43}$/)
    assert.equal((await stat(file)).mode & 0o777, 0o600)
    assert.equal((await readFile(file, "utf8")).trim(), first)
    assert.equal(await loadOrCreateToken(file), first)
  })
})
