// End-to-end over /ws with a fake ACP agent (test/fake-agent.mjs) as the connector.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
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
  let state // the fake agent's saved sessions and the server's session folders
  before(async () => {
    state = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-state-")))
    cwd = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-cwd-")))
    await mkdir(path.join(cwd, "b"))
    await mkdir(path.join(cwd, "a"))
    await mkdir(path.join(cwd, ".hidden"))
    await writeFile(path.join(cwd, "file.txt"), "x")
    server = await startServer({
      port: 0,
      token: TOKEN,
      cwd,
      sessionFoldersFile: path.join(state, "session-folders.json"),
      connectors: [
        { id: "fake", name: "Fake", command: process.execPath, args: [fakeAgent] },
        { id: "missing", name: "Missing", command: "definitely-not-installed-xyz", args: [] },
        { id: "plain", name: "Plain", command: process.execPath, args: [fakeAgent, "--plain"] },
        {
          id: "v3",
          name: "V3",
          command: process.execPath,
          args: [fakeAgent, "--v3", `--store=${path.join(state, "sessions.json")}`],
        },
        {
          id: "env",
          name: "Env",
          command: process.execPath,
          args: [fakeAgent],
          env: { FAKE_AGENT_ENV: "from connector" },
        },
      ],
    })
  })
  after(async () => {
    await server.close()
    await rm(cwd, { recursive: true, force: true })
    await rm(state, { recursive: true, force: true })
  })

  test("hello lists connectors without their command line", async () => {
    const c = await open(server)
    const hello = await c.until((m) => m.type === "hello")
    assert.equal(hello.cwd, cwd)
    assert.deepEqual(hello.connectors, [
      { id: "fake", name: "Fake" },
      { id: "missing", name: "Missing" },
      { id: "plain", name: "Plain" },
      { id: "v3", name: "V3" },
      { id: "env", name: "Env" },
    ])
    c.socket.close()
  })

  test("a connector's env is added to the agent's environment", async () => {
    const c = await open(server)
    c.prompt("env", "env")
    await c.until((m) => m.type === "turn_end")
    assert.equal(textOf(c.messages), "FAKE_AGENT_ENV=from connector")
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

  /** Sends a prompt that makes the fake agent ask, then answers with `optionId`. */
  async function answerPermission(optionId) {
    const c = await open(server)
    c.prompt("permission")
    const request = await c.until((m) => m.type === "permission_request")
    c.socket.send(JSON.stringify({ type: "permission_response", id: request.id, optionId }))
    await c.until((m) => m.type === "turn_end")
    c.socket.close()
    return { request, reply: textOf(c.messages) }
  }

  test("permission requests are forwarded with the tool details and options", async () => {
    const { request } = await answerPermission("allow_once")
    assert.deepEqual(request, {
      type: "permission_request",
      id: request.id,
      toolCallId: "t1",
      title: "Running: echo hi",
      kind: "execute", // taken from the earlier tool_call update
      command: "echo hi",
      options: [
        { id: "allow_once", name: "Yes", kind: "allow_once" },
        { id: "allow_always", name: "Always", kind: "allow_always" },
        { id: "reject_once", name: "No", kind: "reject_once" },
      ],
    })
  })

  test("tool calls are forwarded with their whole state on every change", async () => {
    const c = await open(server)
    c.prompt("tools")
    await c.until((m) => m.type === "turn_end")
    const calls = c.messages.filter((m) => m.type === "tool_call")
    assert.deepEqual(
      calls.map((m) => [m.status, m.output, m.exitCode]),
      [
        ["pending", "", null],
        ["pending", "cat: nope.txt: missing\n", null],
        ["completed", "cat: nope.txt: missing\n", 1],
      ]
    )
    assert.ok(calls.every((m) => m.id === "t9" && m.command === "cat nope.txt"))
    // The reply comes after the tool call.
    const replyAt = c.messages.findIndex((m) => m.type === "agent_text")
    assert.ok(replyAt > c.messages.indexOf(calls[2]))
    c.socket.close()
  })

  test("a denied tool call fails but keeps its descriptive title", async () => {
    const c = await open(server)
    c.prompt("permission")
    const request = await c.until((m) => m.type === "permission_request")
    c.socket.send(JSON.stringify({ type: "permission_response", id: request.id, optionId: "reject_once" }))
    await c.until((m) => m.type === "turn_end")
    const last = c.messages.filter((m) => m.type === "tool_call").at(-1)
    assert.deepEqual(
      [last.status, last.title, last.output],
      ["failed", "Running: echo hi", "User denied tool execution"]
    )
    c.socket.close()
  })

  test("the chosen option goes back to the agent", async () => {
    assert.equal((await answerPermission("allow_once")).reply, "outcome: selected allow_once")
    assert.equal((await answerPermission("reject_once")).reply, "outcome: selected reject_once")
  })

  test("null or an option the agent did not offer cancels", async () => {
    assert.equal((await answerPermission(null)).reply, "outcome: cancelled")
    assert.equal((await answerPermission("allow_everything")).reply, "outcome: cancelled")
  })

  test("a withdrawn request is reported as closed", async () => {
    const c = await open(server)
    c.prompt("permission-withdraw")
    const request = await c.until((m) => m.type === "permission_request")
    const closed = await c.until((m) => m.type === "permission_closed")
    assert.equal(closed.id, request.id)
    await c.until((m) => m.type === "turn_end")
    // We answer the withdrawn request with "cancelled", as ACP asks.
    assert.equal(textOf(c.messages), "outcome: cancelled")
    // Answering it now is an error.
    c.socket.send(JSON.stringify({ type: "permission_response", id: request.id, optionId: "allow_once" }))
    await c.until((m) => m.type === "error" && /No such permission request/.test(m.message))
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
    assert.ok(textOf(c.messages).includes(`cwd ${cwd},`), textOf(c.messages))

    c.messages.length = 0
    c.socket.send(JSON.stringify({ type: "set_cwd", path: path.join(cwd, "a") }))
    const changed = await c.until((m) => m.type === "cwd")
    assert.equal(changed.path, path.join(cwd, "a"))

    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    // New process (cwd a), so the fake agent's session counter starts again at s1.
    assert.ok(
      textOf(c.messages).startsWith(`echo: hi (session s1, cwd ${path.join(cwd, "a")},`),
      textOf(c.messages)
    )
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

  const send = (c, message) => c.socket.send(JSON.stringify(message))

  test("start reports the agents and models before the first prompt", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    const session = await c.until((m) => m.type === "session")
    assert.deepEqual(session, {
      type: "session",
      connectorId: "fake",
      sessionId: "s1",
      agents: [
        { id: "default", name: "Default", description: "The default agent" },
        { id: "fast", name: "Fast" },
        { id: "deep", name: "Deep" },
      ],
      currentAgentId: "default",
      models: [
        { id: "big", name: "Big model" },
        { id: "small", name: "Small model", description: "Cheaper" },
      ],
      currentModelId: "big",
      efforts: [
        { id: "low", name: "low" },
        { id: "medium", name: "medium" },
        { id: "high", name: "high" },
      ],
      currentEffortId: "medium",
    })

    // A prompt right after start reuses that session (no second process).
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /session s1,/)
    assert.equal(c.messages.filter((m) => m.type === "session").length, 1)
    c.socket.close()
  })

  test("set_model and set_agent change what the agent uses", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")

    c.messages.length = 0
    send(c, { type: "set_model", modelId: "small" })
    const afterModel = await c.until((m) => m.type === "session")
    assert.equal(afterModel.currentModelId, "small")
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /agent default, model small, effort none\)$/)

    c.messages.length = 0
    send(c, { type: "set_model", modelId: "big" })
    await c.until((m) => m.type === "session")
    c.messages.length = 0
    // Agent "fast" brings its own model; the UI is told about both changes.
    send(c, { type: "set_agent", agentId: "fast" })
    await c.until((m) => m.type === "session" && m.currentAgentId === "fast")
    const last = () => c.messages.filter((m) => m.type === "session").at(-1)
    assert.equal(last().currentModelId, "small")
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /agent fast, model small, effort none\)$/)
    c.socket.close()
  })

  test("unknown agents and models are rejected and the session keeps working", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    send(c, { type: "set_model", modelId: "nope" })
    await c.until((m) => m.type === "error" && /Unknown model "nope"/.test(m.message))
    send(c, { type: "set_agent", agentId: "nope" })
    await c.until((m) => m.type === "error" && /Unknown agent "nope"/.test(m.message))
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /session s1,/)
    c.socket.close()
  })

  test("set_effort changes the effort; the levels follow the model", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    send(c, { type: "set_effort", effortId: "high" })
    const high = await c.until((m) => m.type === "session" && m.currentEffortId === "high")
    assert.equal(high.efforts.length, 3)
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /model big, effort high\)$/)

    // "small" has no effort levels: the list empties with the model change.
    c.messages.length = 0
    send(c, { type: "set_model", modelId: "small" })
    const small = await c.until((m) => m.type === "session" && m.currentModelId === "small")
    assert.deepEqual([small.efforts, small.currentEffortId], [[], null])
    send(c, { type: "set_effort", effortId: "high" })
    await c.until((m) => m.type === "error" && /not available for this model/.test(m.message))
    c.socket.close()
  })

  test("an agent switch that changes the model clears the efforts until the agent reports them", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    send(c, { type: "set_model", modelId: "small" })
    await c.until((m) => m.type === "session" && m.currentModelId === "small")
    c.messages.length = 0
    send(c, { type: "set_agent", agentId: "deep" }) // brings model "big"
    const switched = await c.until((m) => m.type === "session" && m.currentModelId === "big")
    assert.deepEqual([switched.efforts, switched.currentEffortId], [[], null])

    // The metadata that comes with the next prompt fills them in.
    c.prompt("hi")
    const known = await c.until((m) => m.type === "session" && m.efforts.length === 3)
    assert.equal(known.currentEffortId, "medium")
    await c.until((m) => m.type === "turn_end")
    c.socket.close()
  })

  test("set_effort rejects unknown levels and keeps the session", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    send(c, { type: "set_effort", effortId: "ultra" })
    await c.until((m) => m.type === "error" && /"ultra" is not available/.test(m.message))
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /session s1,.*effort medium\)$/)
    c.socket.close()
  })

  test("cancel stops a streaming reply; the text so far is kept", async () => {
    const c = await open(server)
    c.prompt("slow")
    await c.until((m) => m.type === "agent_text" && m.text === "chunk 3 ")
    c.socket.send(JSON.stringify({ type: "cancel" }))
    const end = await c.until((m) => m.type === "turn_end")
    assert.equal(end.stopReason, "cancelled")
    const text = textOf(c.messages)
    assert.match(text, /^chunk 1 chunk 2 chunk 3 /)
    assert.ok(!text.includes("chunk 40"), text)

    // The conversation goes on normally.
    c.messages.length = 0
    c.prompt("hi")
    const next = await c.until((m) => m.type === "turn_end")
    assert.equal(next.stopReason, "end_turn")
    assert.match(textOf(c.messages), /^echo: hi \(session s1,/)
    c.socket.close()
  })

  test("cancel while a permission request is open closes it", async () => {
    const c = await open(server)
    c.prompt("permission")
    const request = await c.until((m) => m.type === "permission_request")
    c.socket.send(JSON.stringify({ type: "cancel" }))
    const closed = await c.until((m) => m.type === "permission_closed")
    assert.equal(closed.id, request.id)
    const end = await c.until((m) => m.type === "turn_end")
    assert.equal(end.stopReason, "cancelled")
    c.socket.close()
  })

  test("cancel with nothing running does nothing", async () => {
    const c = await open(server)
    c.socket.send(JSON.stringify({ type: "cancel" })) // no session yet
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    c.socket.send(JSON.stringify({ type: "cancel" })) // session, but no prompt
    c.prompt("hi")
    const end = await c.until((m) => m.type === "turn_end")
    assert.equal(end.stopReason, "end_turn")
    assert.equal(c.messages.filter((m) => m.type === "error").length, 0)
    c.socket.close()
  })

  test("V3 config options: agents, models and effort come from configOptions", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    const session = await c.until((m) => m.type === "session")
    assert.deepEqual(
      [session.agents.map((a) => a.id), session.currentAgentId],
      [["default", "fast", "deep"], "default"]
    )
    assert.deepEqual([session.models.map((m) => m.id), session.currentModelId], [["big", "small"], "big"])
    assert.deepEqual(
      [session.efforts.map((e) => e.id), session.currentEffortId],
      [["low", "medium", "high"], "medium"]
    )
    assert.equal(session.models[0].name, "BIG") // names from the options
    c.socket.close()
  })

  test("V3 config options: changes go through set_config_option; effort follows the model", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    await c.until((m) => m.type === "session")
    const last = () => c.messages.filter((m) => m.type === "session").at(-1)

    send(c, { type: "set_effort", effortId: "high" })
    await c.until((m) => m.type === "session" && m.currentEffortId === "high")
    send(c, { type: "set_model", modelId: "small" }) // no effort levels
    await c.until((m) => m.type === "session" && m.currentModelId === "small")
    assert.deepEqual([last().efforts, last().currentEffortId], [[], null])

    send(c, { type: "set_agent", agentId: "deep" }) // brings model "big" back
    await c.until((m) => m.type === "session" && m.currentAgentId === "deep" && m.currentModelId === "big")
    assert.equal(last().efforts.length, 3)

    c.messages.length = 0
    c.prompt("hi", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /agent deep, model big, effort high\)$/)
    send(c, { type: "set_model", modelId: "nope" })
    await c.until((m) => m.type === "error" && /Unknown model "nope"/.test(m.message))
    c.socket.close()
  })

  test("V3 sessions: listed with their folder, new_session starts another, open_session replays one", async () => {
    // A folder of its own, to tell its sessions from those of other tests (all are listed).
    const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-sessions-")))
    const here = (list) => list.sessions.filter((s) => s.cwd === folder)
    const c = await open(server)
    send(c, { type: "set_cwd", path: folder })
    await c.until((m) => m.type === "cwd")
    send(c, { type: "start", connectorId: "v3" })
    const first = await c.until((m) => m.type === "session")
    // The open session is listed even before it has a title.
    let list = await c.until((m) => m.type === "sessions")
    assert.deepEqual(here(list).map((s) => [s.id, s.title]), [[first.sessionId, "New Session"]])

    c.messages.length = 0
    c.prompt("first question", "v3")
    await c.until((m) => m.type === "turn_end")
    list = await c.until((m) => m.type === "sessions" && here(m)[0]?.title === "first question")
    assert.equal(here(list)[0].id, first.sessionId)
    assert.match(here(list)[0].updatedAt, /^\d{4}-\d\d-\d\dT/)

    send(c, { type: "set_effort", effortId: "high" })
    await c.until((m) => m.type === "session" && m.currentEffortId === "high")
    c.messages.length = 0
    send(c, { type: "new_session", connectorId: "v3" })
    assert.equal((await c.until((m) => m.type === "conversation")).sessionId, null)
    // New session, same effort.
    const second = await c.until(
      (m) => m.type === "session" && m.sessionId !== first.sessionId && m.currentEffortId === "high"
    )
    list = await c.until((m) => m.type === "sessions")
    assert.deepEqual(here(list).map((s) => s.id).sort(), [first.sessionId, second.sessionId].sort())

    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "v3", sessionId: first.sessionId })
    assert.equal((await c.until((m) => m.type === "conversation")).sessionId, first.sessionId)
    await c.until((m) => m.type === "session" && m.sessionId === first.sessionId)
    const replay = c.messages.filter((m) => m.type === "user_text" || m.type === "agent_text")
    assert.deepEqual(replay.map((m) => m.type), ["user_text", "agent_text"])
    assert.equal(replay[0].text, "first question")
    assert.match(replay[1].text, /^echo: first question/)
    // The empty second session is no longer the open one, so it is not listed.
    list = await c.until((m) => m.type === "sessions")
    assert.deepEqual(here(list).map((s) => s.id), [first.sessionId])

    c.messages.length = 0
    c.prompt("again", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`session ${first.sessionId}`))
    assert.equal(c.messages.filter((m) => m.type === "error").length, 0)
    c.socket.close()
    await rm(folder, { recursive: true, force: true })
  })

  test("set_cwd moves an open V3 session to the new folder; it opens there next time", async () => {
    const one = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-one-")))
    const two = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-two-")))
    const c = await open(server)
    send(c, { type: "set_cwd", path: one })
    await c.until((m) => m.type === "cwd")
    send(c, { type: "start", connectorId: "v3" })
    const { sessionId } = await c.until((m) => m.type === "session")
    c.prompt("in one", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.doesNotMatch(textOf(c.messages), /my-code-context/) // not moved: no note
    send(c, { type: "set_effort", effortId: "high" })
    await c.until((m) => m.type === "session" && m.currentEffortId === "high")

    c.messages.length = 0
    send(c, { type: "set_cwd", path: two })
    assert.equal((await c.until((m) => m.type === "cwd")).path, two)
    // Same session (same effort), its history not sent again, no new conversation.
    await c.until((m) => m.type === "session" && m.sessionId === sessionId && m.currentEffortId === "high")
    const list = await c.until((m) => m.type === "sessions")
    assert.equal(list.sessions.find((s) => s.id === sessionId)?.cwd, two)
    assert.deepEqual(
      c.messages.filter((m) => ["conversation", "user_text", "agent_text"].includes(m.type)),
      []
    )
    c.prompt("in two", "v3")
    await c.until((m) => m.type === "turn_end")
    // The first prompt after the move tells the agent the new folder; later ones do not.
    const note = `<my-code-context>The working directory is now ${two}. Use it as the workspace root;`
    assert.ok(textOf(c.messages).startsWith(`echo: ${note}`), textOf(c.messages))
    assert.match(textOf(c.messages), new RegExp(`in two \\(session ${sessionId}, cwd ${two},`))
    c.messages.length = 0
    c.prompt("plain", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /^echo: plain \(/)
    c.socket.close()

    // A new connection (e.g. after a restart) lists it in two and opens it there.
    const d = await open(server)
    send(d, { type: "start", connectorId: "v3" }) // in the server's initial folder
    const listed = await d.until((m) => m.type === "sessions")
    assert.equal(listed.sessions.find((s) => s.id === sessionId)?.cwd, two)
    d.messages.length = 0
    send(d, { type: "open_session", connectorId: "v3", sessionId })
    assert.equal((await d.until((m) => m.type === "cwd")).path, two)
    await d.until((m) => m.type === "session" && m.sessionId === sessionId)
    // Replayed as sent, note included (the UI hides it).
    assert.deepEqual(
      d.messages.filter((m) => m.type === "user_text").map((m) => m.text.replace(/^<my-code-context>[\s\S]*?<\/my-code-context>\s*/, "")),
      ["in one", "in two", "plain"]
    )
    d.messages.length = 0
    d.prompt("again", "v3")
    await d.until((m) => m.type === "turn_end")
    // Opened in the folder it was moved to: told again (its context still names the first one).
    assert.ok(textOf(d.messages).startsWith(`echo: ${note}`), textOf(d.messages))
    assert.match(textOf(d.messages), new RegExp(`cwd ${two},`))
    assert.equal(d.messages.filter((m) => m.type === "error").length, 0)
    d.socket.close()
    await rm(one, { recursive: true, force: true })
    await rm(two, { recursive: true, force: true })
  })

  test("open_session: an unknown id, a missing folder or a bad message is an error", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    await c.until((m) => m.type === "session")
    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "v3", sessionId: "nope" })
    await c.until((m) => m.type === "error" && /Unknown session "nope"/.test(m.message))
    // A session whose folder was deleted.
    const gone = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-gone-")))
    const d = await open(server)
    send(d, { type: "set_cwd", path: gone })
    await d.until((m) => m.type === "cwd")
    send(d, { type: "start", connectorId: "v3" })
    const { sessionId } = await d.until((m) => m.type === "session")
    d.socket.close()
    await rm(gone, { recursive: true, force: true })
    c.messages.length = 0
    send(c, { type: "new_session", connectorId: "v3" }) // lists the sessions again
    await c.until((m) => m.type === "sessions")
    send(c, { type: "open_session", connectorId: "v3", sessionId })
    await c.until((m) => m.type === "error" && /no longer exists/.test(m.message))
    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "fake" })
    await c.until((m) => m.type === "error" && /Expected/.test(m.message))
    // Agents without session/list report an empty list.
    send(c, { type: "start", connectorId: "fake" })
    assert.deepEqual((await c.until((m) => m.type === "sessions" && m.sessions.length === 0)).sessions, [])
    c.socket.close()
  })

  test("git: the branch of the working directory after hello, folder changes and turns", async () => {
    const repo = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-repo-")))
    const git = (...args) =>
      execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args])
    git("init", "--quiet", "--initial-branch=main")
    git("commit", "--quiet", "--allow-empty", "-m", "first")
    const c = await open(server)
    assert.equal((await c.until((m) => m.type === "git")).branch, null) // cwd is not a repo
    c.messages.length = 0
    send(c, { type: "set_cwd", path: repo })
    assert.equal((await c.until((m) => m.type === "git")).branch, "main")
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    git("switch", "--quiet", "-c", "feat/y") // e.g. the agent switches branches
    c.messages.length = 0
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    const after = await c.until((m) => m.type === "git")
    assert.equal(after.branch, "feat/y")
    assert.deepEqual(after.branches.sort(), ["feat/y", "main"])

    c.messages.length = 0
    send(c, { type: "switch_branch", branch: "main" })
    assert.equal((await c.until((m) => m.type === "git")).branch, "main")
    c.messages.length = 0
    send(c, { type: "switch_branch", branch: "nope" })
    await c.until((m) => m.type === "error" && /No local branch "nope"/.test(m.message))
    assert.equal((await c.until((m) => m.type === "git")).branch, "main")
    c.socket.close()
    await rm(repo, { recursive: true, force: true })
  })

  test("set_agent before any session is an error", async () => {
    const c = await open(server)
    send(c, { type: "set_agent", agentId: "fast" })
    await c.until((m) => m.type === "error" && /pick a connector first/.test(m.message))
    c.socket.close()
  })

  test("a connector without agents or models reports empty lists", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "plain" })
    const session = await c.until((m) => m.type === "session")
    assert.deepEqual(
      [session.agents, session.currentAgentId, session.models, session.currentModelId],
      [[], null, [], null]
    )
    assert.deepEqual(
      [session.efforts, session.currentEffortId],
      [[], null]
    )
    c.socket.close()
  })

  test("set_cwd restarts the session for the same connector, agent and model", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    send(c, { type: "set_agent", agentId: "fast" }) // also switches the model to "small"
    await c.until((m) => m.type === "session" && m.currentAgentId === "fast")
    send(c, { type: "set_model", modelId: "big" })
    await c.until((m) => m.type === "session" && m.currentModelId === "big")
    send(c, { type: "set_effort", effortId: "high" })
    await c.until((m) => m.type === "session" && m.currentEffortId === "high")
    c.messages.length = 0
    send(c, { type: "set_cwd", path: path.join(cwd, "b") })
    await c.until((m) => m.type === "cwd")
    const session = await c.until(
      (m) =>
        m.type === "session" &&
        m.currentAgentId === "fast" &&
        m.currentModelId === "big" &&
        m.currentEffortId === "high"
    )
    assert.equal(session.connectorId, "fake")
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.ok(textOf(c.messages).includes(`cwd ${path.join(cwd, "b")},`), textOf(c.messages))
    assert.match(textOf(c.messages), /agent fast, model big, effort high\)$/)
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
