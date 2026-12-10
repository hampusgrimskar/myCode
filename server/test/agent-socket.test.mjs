// End-to-end over /ws with a fake ACP agent (test/fake-agent.mjs) as the connector.
import assert from "node:assert/strict"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import WebSocket from "ws"
import { startServer } from "../dist/index.js"

const TOKEN = "test-token-0123456789"
const fakeAgent = path.join(import.meta.dirname, "fake-agent.mjs")

/** Opens /ws and collects messages; `until(pred)` resolves once a matching message arrives. */
async function open(server) {
  const url = `${server.url.replace("http", "ws")}/ws?token=${TOKEN}`
  const socket = new WebSocket(url, { origin: "http://localhost:5173" })
  const messages = []
  const waiters = []
  socket.on("message", (data) => {
    messages.push(JSON.parse(data.toString()))
    for (const w of [...waiters]) if (w.check()) waiters.splice(waiters.indexOf(w), 1)
  })
  await new Promise((resolve, reject) => {
    socket.once("open", resolve)
    socket.once("error", reject)
  })
  const until = (pred, ms = 10_000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout: ${JSON.stringify(messages)}`)), ms)
      const w = {
        check: () => {
          const found = messages.find(pred)
          if (found) (clearTimeout(timer), resolve(found))
          return Boolean(found)
        },
      }
      if (!w.check()) waiters.push(w)
    })
  const prompt = (text, connectorId = "fake") =>
    socket.send(JSON.stringify({ type: "prompt", connectorId, text }))
  return { socket, messages, until, prompt }
}

const textOf = (messages) =>
  messages.filter((m) => m.type === "agent_text").map((m) => m.text).join("")

describe("agent socket", () => {
  let server
  let cwd // initial working directory (a temp folder with subfolders "a", "b", ".hidden" and a file)
  before(async () => {
    cwd = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-cwd-")))
    await mkdir(path.join(cwd, "b"))
    await mkdir(path.join(cwd, "a"))
    await mkdir(path.join(cwd, ".hidden"))
    await writeFile(path.join(cwd, "file.txt"), "x")
    server = await startServer({
      port: 0,
      token: TOKEN,
      cwd,
      connectors: [
        { id: "fake", name: "Fake", command: process.execPath, args: [fakeAgent] },
        { id: "missing", name: "Missing", command: "definitely-not-installed-xyz", args: [] },
      ],
    })
  })
  after(async () => {
    await server.close()
    await rm(cwd, { recursive: true, force: true })
  })

  test("hello lists connectors without their command line", async () => {
    const c = await open(server)
    const hello = await c.until((m) => m.type === "hello")
    assert.equal(hello.cwd, cwd)
    assert.deepEqual(hello.connectors, [
      { id: "fake", name: "Fake" },
      { id: "missing", name: "Missing" },
    ])
    c.socket.close()
  })

  test("prompt streams the reply, then turn_end; the session is reused", async () => {
    const c = await open(server)
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /^echo: hi \(session s1, cwd /)

    c.messages.length = 0
    c.prompt("again")
    const end = await c.until((m) => m.type === "turn_end")
    assert.equal(end.stopReason, "end_turn")
    assert.match(textOf(c.messages), /^echo: again \(session s1, cwd /)
    c.socket.close()
  })

  test("permission requests are declined and reported", async () => {
    const c = await open(server)
    c.prompt("permission")
    const notice = await c.until((m) => m.type === "permission_declined")
    assert.equal(notice.title, "Run rm -rf /")
    await c.until((m) => m.type === "turn_end")
    c.socket.close()
  })

  test("unknown connector, empty prompt and bad JSON are errors", async () => {
    const c = await open(server)
    c.prompt("hi", "nope")
    await c.until((m) => m.type === "error" && /Unknown connector/.test(m.message))
    c.prompt("   ")
    await c.until((m) => m.type === "error" && /Expected/.test(m.message))
    c.socket.send("{not json")
    await c.until((m) => m.type === "error" && /Invalid JSON/.test(m.message))
    c.socket.close()
  })

  test("a connector that is not installed reports an error", async () => {
    const c = await open(server)
    c.prompt("hi", "missing")
    const error = await c.until((m) => m.type === "error")
    assert.match(error.message, /Could not start "definitely-not-installed-xyz"/)
    c.socket.close()
  })

  test("an agent that crashes reports an error and the next prompt starts a new session", async () => {
    const c = await open(server)
    c.prompt("crash")
    await c.until((m) => m.type === "error")
    c.messages.length = 0
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /^echo: hi/)
    c.socket.close()
  })

  test("agents start in the working directory; set_cwd moves the next session", async () => {
    const c = await open(server)
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.ok(textOf(c.messages).endsWith(`cwd ${cwd})`), textOf(c.messages))

    c.messages.length = 0
    c.socket.send(JSON.stringify({ type: "set_cwd", path: path.join(cwd, "a") }))
    const changed = await c.until((m) => m.type === "cwd")
    assert.equal(changed.path, path.join(cwd, "a"))

    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    // New process (cwd a), so the fake agent's session counter starts again at s1.
    assert.equal(textOf(c.messages), `echo: hi (session s1, cwd ${path.join(cwd, "a")})`)
    c.socket.close()
  })

  test("set_cwd rejects relative paths, missing folders and files", async () => {
    const c = await open(server)
    for (const [input, pattern] of [
      ["relative/path", /absolute path/],
      [path.join(cwd, "nope"), /Folder not found/],
      [path.join(cwd, "file.txt"), /Not a folder/],
    ]) {
      c.messages.length = 0
      c.socket.send(JSON.stringify({ type: "set_cwd", path: input }))
      const error = await c.until((m) => m.type === "error")
      assert.match(error.message, pattern)
    }
    c.socket.close()
  })

  test("set_cwd accepts ~", async () => {
    const c = await open(server)
    c.socket.send(JSON.stringify({ type: "set_cwd", path: "~" }))
    const changed = await c.until((m) => m.type === "cwd")
    assert.equal(changed.path, os.homedir())
    c.socket.close()
  })

  const dirs = (query) =>
    fetch(`${server.url}/api/dirs${query}`, { headers: { Authorization: `Bearer ${TOKEN}` } })

  test("/api/dirs lists visible subfolders, sorted, defaulting to the working directory", async () => {
    const res = await dirs("")
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { path: cwd, parent: path.dirname(cwd), dirs: ["a", "b"] })

    const root = await (await dirs("?path=/")).json()
    assert.equal(root.parent, null)
  })

  test("/api/dirs rejects bad paths and requires the token", async () => {
    const bad = await dirs(`?path=${encodeURIComponent(path.join(cwd, "file.txt"))}`)
    assert.equal(bad.status, 400)
    assert.match((await bad.json()).error, /Not a folder/)
    assert.equal((await fetch(`${server.url}/api/dirs`)).status, 401)
  })
})
