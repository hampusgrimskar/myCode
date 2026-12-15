// The terminal endpoint (/term): same protection as /ws, and a real shell in a pseudo-terminal.
import assert from "node:assert/strict"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import WebSocket from "ws"
import { startServer } from "../dist/index.js"

const TOKEN = "test-token-0123456789"
const ORIGIN = "http://localhost:5173"

describe("terminal", () => {
  let server
  let dir
  const previousShell = process.env.SHELL
  before(async () => {
    process.env.SHELL = "/bin/sh" // the same shell wherever the tests run
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-term-")))
    server = await startServer({
      port: 0,
      token: TOKEN,
      cwd: dir,
      sessionsFile: path.join(dir, "sessions.json"),
      modelsFile: path.join(dir, "models.json"),
      agentsFile: path.join(dir, "agents.json"),
      settingsFile: path.join(dir, "settings.json"),
    })
  })
  after(async () => {
    process.env.SHELL = previousShell
    await server.close()
    await rm(dir, { recursive: true, force: true })
  })

  const url = (token) => `${server.url.replace("http", "ws")}/term${token ? `?token=${token}` : ""}`

  function open(token = TOKEN, origin = ORIGIN) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url(token), origin ? { origin } : {})
      const messages = []
      const waiters = []
      socket.on("message", (data) => {
        const message = JSON.parse(data.toString())
        messages.push(message)
        for (const waiter of [...waiters]) waiter()
      })
      const client = {
        socket,
        messages,
        send: (message) => socket.send(JSON.stringify(message)),
        /** Resolves when a message (or the output so far) satisfies `test`. */
        until: (test, ms = 8000) =>
          new Promise((ok, fail) => {
            const timer = setTimeout(() => fail(new Error(`timeout; got ${JSON.stringify(messages)}`)), ms)
            const check = () => {
              const found = test(messages)
              if (found) {
                clearTimeout(timer)
                waiters.splice(waiters.indexOf(check), 1)
                ok(found)
              }
            }
            waiters.push(check)
            check()
          }),
        output: () => messages.filter((m) => m.type === "output").map((m) => m.data).join(""),
      }
      socket.once("open", () => resolve(client))
      socket.once("error", reject)
    })
  }

  test("is protected like /ws: a token and a local origin are needed", async () => {
    await assert.rejects(open(null), /401/)
    await assert.rejects(open("wrong"), /401/)
    await assert.rejects(open(TOKEN, "https://example.com"), /401/)
  })

  test("runs a shell in the folder, takes input and reports its end", async () => {
    const term = await open()
    term.send({ type: "start", cols: 100, rows: 30 })
    const started = await term.until((m) => m.find((x) => x.type === "started"))
    assert.equal(started.cwd, dir)
    term.send({ type: "input", data: "echo hello-$((40+2)); pwd; stty size\n" })
    await term.until(() => term.output().includes("hello-42") && term.output().includes("30 100"))
    assert.ok(term.output().includes(dir))
    term.send({ type: "resize", cols: 90, rows: 20 })
    term.send({ type: "input", data: "stty size\n" })
    await term.until(() => term.output().includes("20 90"))
    term.send({ type: "input", data: "exit 3\n" })
    assert.equal((await term.until((m) => m.find((x) => x.type === "exit"))).code, 3)
    term.socket.close()
  })

  test("starts in the folder asked for; a bad folder is an error, not a shell", async () => {
    const term = await open()
    term.send({ type: "start", cwd: os.tmpdir() })
    assert.equal((await term.until((m) => m.find((x) => x.type === "started"))).cwd, path.resolve(os.tmpdir()))
    term.send({ type: "start", cwd: path.join(dir, "missing") })
    assert.match((await term.until((m) => m.find((x) => x.type === "error"))).message, /not found/i)
    term.socket.close()
  })

  test("a new start replaces the running shell", async () => {
    const term = await open()
    term.send({ type: "start" })
    await term.until((m) => m.filter((x) => x.type === "started").length === 1)
    term.send({ type: "input", data: "export MARK=old\n" })
    term.send({ type: "start" })
    await term.until((m) => m.filter((x) => x.type === "started").length === 2)
    term.send({ type: "input", data: 'echo "[${MARK:-fresh}]"\n' })
    await term.until(() => term.output().includes("[fresh]"))
    assert.ok(!term.messages.some((m) => m.type === "exit"), "the replaced shell does not report an exit")
    term.socket.close()
  })
})
