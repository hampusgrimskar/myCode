// End-to-end over /ws with a fake ACP agent (test/fake-agent.mjs) as the connector.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { mkdir, mkdtemp, readFile, realpath, rm, stat, utimes, writeFile } from "node:fs/promises"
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
  const c = { lastSession: null }
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString())
    if (message.type === "session") c.lastSession = message
    messages.push(message)
    // A stored transcript: its messages count as sent, as the UI applies them (marked).
    if (message.type === "history") for (const m of message.messages) messages.push({ ...m, fromHistory: true })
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
  return Object.assign(c, { socket, messages, until, prompt })
}

const CATEGORIES = { agent: "mode", model: "model", effort: "thought_level" }
/** The option of a "session" message for agents, models or effort (by ACP category). */
const optionOf = (session, kind) => session.options.find((o) => o.category === CATEGORIES[kind])
/** Its values; [] when the session does not offer it. */
const list = (session, kind) => optionOf(session, kind)?.choices ?? []
/** Its current value; null when the session does not offer it. */
const cur = (session, kind) => optionOf(session, kind)?.currentId ?? null
/** Sends set_option for the agent, model or effort option of the last "session" message. */
const setOption = (c, kind, value) =>
  c.socket.send(
    JSON.stringify({ type: "set_option", optionId: optionOf(c.lastSession, kind).id, value })
  )

const textOf = (messages) =>
  messages.filter((m) => m.type === "agent_text").map((m) => m.text).join("")

describe("agent socket", () => {
  let server
  let cwd // initial working directory (a temp folder with subfolders "a", "b", ".hidden" and a file)
  let state // the fake agent's saved sessions and the server's session folders
  before(async () => {
    state = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-state-")))
    cwd = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-cwd-")))
    await mkdir(path.join(cwd, "b"))
    await mkdir(path.join(cwd, "a"))
    await mkdir(path.join(cwd, ".hidden"))
    await writeFile(path.join(cwd, "file.txt"), "x")
    server = await startServer({
      port: 0,
      token: TOKEN,
      cwd,
      sessionsFile: path.join(state, "tango-sessions.json"),
      modelsFile: path.join(state, "tango-models.json"),
      agentsFile: path.join(state, "tango-agents.json"),
      homeDir: state,
      settingsFile: path.join(state, "tango-settings.json"),
      transcriptsDir: path.join(state, "transcripts"),
      projectsFile: path.join(state, "projects.json"),
      projectsDir: path.join(state, "projects"),
      connectors: [
        { id: "fake", name: "Fake", command: process.execPath, args: [fakeAgent], agentOption: "mode" },
        { id: "missing", name: "Missing", command: "definitely-not-installed-xyz", args: [] },
        { id: "plain", name: "Plain", command: process.execPath, args: [fakeAgent, "--plain"] },
        {
          id: "slowstart",
          name: "Slow start",
          command: process.execPath,
          args: [fakeAgent, "--slow-start=1500"],
        },
        {
          id: "v3",
          name: "V3",
          command: process.execPath,
          args: [fakeAgent, "--v3", `--store=${path.join(state, "sessions.json")}`],
          agentOption: "mode",
        },
        {
          // Like Kiro: tells its model the folders only when a session is created.
          id: "v3once",
          name: "V3 once",
          command: process.execPath,
          args: [fakeAgent, "--v3", `--store=${path.join(state, "sessions.json")}`],
          foldersOnlyAtStart: true,
        },
        {
          id: "env",
          name: "Env",
          command: process.execPath,
          args: [fakeAgent],
          env: { FAKE_AGENT_ENV: "from connector" },
        },
        {
          id: "fork-cursors",
          name: "Fork at cursors",
          command: process.execPath,
          args: [fakeAgent, "--v3", "--fork=cursors", `--store=${path.join(state, "sessions.json")}`],
        },
        {
          id: "fork-kiro",
          name: "Fork at Kiro ids",
          command: process.execPath,
          args: [fakeAgent, "--v3", "--fork=kiro", `--store=${path.join(state, "sessions.json")}`],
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
      { id: "fake", name: "Fake", agentOption: "mode" },
      { id: "missing", name: "Missing" },
      { id: "plain", name: "Plain" },
      { id: "slowstart", name: "Slow start" },
      { id: "v3", name: "V3", agentOption: "mode" },
      { id: "v3once", name: "V3 once" },
      { id: "env", name: "Env" },
      { id: "fork-cursors", name: "Fork at cursors" },
      { id: "fork-kiro", name: "Fork at Kiro ids" },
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

  test("git actions do not wait for a running reply", async () => {
    const c = await open(server)
    c.prompt("slow") // streams for 2 s
    await c.until((m) => m.type === "agent_text")
    c.socket.send(JSON.stringify({ type: "fetch" }))
    await c.until((m) => m.type === "sync_result" && m.action === "fetch")
    assert.ok(!c.messages.some((m) => m.type === "turn_end"), "answered while the reply was still running")
    await c.until((m) => m.type === "turn_end")
    c.socket.close()
  })

  test("picking another agent calls off a start that is still under way", async () => {
    const c = await open(server)
    const sent = Date.now()
    c.socket.send(JSON.stringify({ type: "start", connectorId: "slowstart" }))
    await new Promise((resolve) => setTimeout(resolve, 100))
    c.socket.send(JSON.stringify({ type: "start", connectorId: "fake" }))
    const session = await c.until((m) => m.type === "session")
    assert.equal(session.connectorId, "fake")
    assert.ok(Date.now() - sent < 1400, "did not wait for the slow start")
    await new Promise((resolve) => setTimeout(resolve, 1700))
    assert.ok(!c.messages.some((m) => m.type === "error"), JSON.stringify(c.messages.filter((m) => m.type === "error")))
    assert.equal(c.messages.filter((m) => m.type === "session").length, 1, "the called-off agent never reports a session")
    c.socket.close()
  })

  test("a folder change during a start starts that agent again in the new folder", async () => {
    const c = await open(server)
    c.socket.send(JSON.stringify({ type: "start", connectorId: "slowstart" }))
    await new Promise((resolve) => setTimeout(resolve, 100))
    c.socket.send(JSON.stringify({ type: "set_cwd", path: path.join(cwd, "a") }))
    await c.until((m) => m.type === "cwd")
    const session = await c.until((m) => m.type === "session", 5000)
    assert.equal(session.connectorId, "slowstart")
    c.prompt("hi", "slowstart")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`cwd ${path.join(cwd, "a").replace(/[/\\.]/g, "\\$&")}`))
    assert.ok(!c.messages.some((m) => m.type === "error"))
    c.socket.close()
  })

  test("the model's reasoning is forwarded as agent_thought, before the reply", async () => {
    const c = await open(server)
    c.prompt("think")
    await c.until((m) => m.type === "turn_end")
    const streamed = c.messages.filter((m) => m.type === "agent_thought" || m.type === "agent_text")
    assert.deepEqual(
      streamed.map((m) => [m.type, m.text]),
      [
        ["agent_thought", "Let me "],
        ["agent_thought", "think about "],
        ["agent_thought", "**this**."],
        ["agent_text", "The answer."],
      ]
    )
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
      proposal: null, // only file edits have one
      options: [
        { id: "allow_once", name: "Yes", kind: "allow_once" },
        { id: "allow_always", name: "Always", kind: "allow_always" },
        { id: "reject_once", name: "No", kind: "reject_once" },
      ],
      mcpServer: null, // not an MCP tool
      subagent: null, // the session's own agent asks
    })
  })

  describe("auto-approve", () => {
    /** Sends the rules, prompts "permission" or "permission-mcp" and returns what the connection saw. */
    async function withRules(rules, prompt = "permission") {
      const c = await open(server)
      c.socket.send(JSON.stringify({ type: "set_auto_approve", ...rules }))
      c.prompt(prompt)
      await c.until((m) => m.type === "turn_end")
      c.socket.close()
      return c
    }

    test("a kind the user approved is answered with allow once, and shown as answered", async () => {
      const c = await withRules({ kinds: ["execute"], mcp: {} })
      assert.equal(textOf(c.messages), "outcome: selected allow_once")
      const types = c.messages.map((m) => m.type)
      assert.ok(types.indexOf("permission_request") < types.indexOf("permission_answered"))
      const answered = c.messages.find((m) => m.type === "permission_answered")
      assert.deepEqual(answered, {
        type: "permission_answered",
        id: c.messages.find((m) => m.type === "permission_request").id,
        optionId: "allow_once",
        auto: true,
      })
    })

    test("a kind that is not approved still asks the user", async () => {
      const c = await open(server)
      c.socket.send(JSON.stringify({ type: "set_auto_approve", kinds: ["read", "edit"], mcp: {} }))
      c.prompt("permission")
      const request = await c.until((m) => m.type === "permission_request")
      c.socket.send(JSON.stringify({ type: "permission_response", id: request.id, optionId: "reject_once" }))
      await c.until((m) => m.type === "turn_end")
      assert.equal(textOf(c.messages), "outcome: selected reject_once")
      assert.ok(!c.messages.some((m) => m.type === "permission_answered"))
      c.socket.close()
    })

    test("an MCP tool follows its server, not the kind rules", async () => {
      // "other" is approved, but the tool belongs to the server "jira": it still asks.
      const c = await open(server)
      c.socket.send(JSON.stringify({ type: "set_auto_approve", kinds: ["other"], mcp: {} }))
      c.prompt("permission-mcp")
      const request = await c.until((m) => m.type === "permission_request")
      assert.equal(request.mcpServer, "jira")
      c.socket.send(JSON.stringify({ type: "permission_response", id: request.id, optionId: "reject_once" }))
      await c.until((m) => m.type === "turn_end")
      c.socket.close()
    })

    test("an MCP server approved for another agent does not count", async () => {
      const c = await open(server)
      c.socket.send(JSON.stringify({ type: "set_auto_approve", kinds: [], mcp: { other_agent: ["jira"] } }))
      c.prompt("permission-mcp")
      const request = await c.until((m) => m.type === "permission_request")
      c.socket.send(JSON.stringify({ type: "permission_response", id: request.id, optionId: "allow_once" }))
      await c.until((m) => m.type === "turn_end")
      assert.ok(!c.messages.some((m) => m.type === "permission_answered"))
      c.socket.close()
    })

    test("an MCP server approved for this agent is answered at once", async () => {
      const c = await open(server)
      const hello = await c.until((m) => m.type === "hello")
      const connectorId = hello.connectors[0].id
      c.socket.send(JSON.stringify({ type: "set_auto_approve", kinds: [], mcp: { [connectorId]: ["jira"] } }))
      c.prompt("permission-mcp")
      await c.until((m) => m.type === "turn_end")
      assert.equal(textOf(c.messages), "outcome: selected allow_once")
      c.socket.close()
    })

    test("rules in the wrong shape are rejected and change nothing", async () => {
      const c = await open(server)
      c.socket.send(JSON.stringify({ type: "set_auto_approve", kinds: "execute", mcp: {} }))
      await c.until((m) => m.type === "error" && /set_auto_approve/.test(m.message))
      c.socket.close()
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
    assert.match(error.message, /Could not start "definitely-not-installed-xyz": not installed/)
    assert.equal(error.connectorId, "missing") // the UI shows it with that agent
    // Other errors name no connector.
    send(c, { type: "open_session", connectorId: "v3", sessionId: "nope" })
    const other = await c.until((m) => m.type === "error" && /Unknown session/.test(m.message))
    assert.equal(other.connectorId, undefined)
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
    // Kiro V2 style: modes, models and Kiro's effort metadata, shown as three options.
    assert.deepEqual(session, {
      type: "session",
      connectorId: "fake",
      sessionId: "s1",
      images: true,
      options: [
        {
          id: "mode",
          name: "Agent",
          category: "mode",
          choices: [
            { id: "default", name: "Default", description: "The default agent" },
            { id: "fast", name: "Fast" },
            { id: "deep", name: "Deep" },
          ],
          currentId: "default",
        },
        {
          id: "model",
          name: "Model",
          category: "model",
          choices: [
            { id: "big", name: "Big model" },
            { id: "small", name: "Small model", description: "Cheaper" },
          ],
          currentId: "big",
        },
        {
          id: "effort",
          name: "Effort",
          category: "thought_level",
          choices: [
            { id: "low", name: "low" },
            { id: "medium", name: "medium" },
            { id: "high", name: "high" },
          ],
          currentId: "medium",
        },
      ],
    })

    // A prompt right after start reuses that session (no second process).
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /session s1,/)
    assert.equal(c.messages.filter((m) => m.type === "session").length, 1)
    c.socket.close()
  })

  test("set_option changes the model and the agent", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")

    c.messages.length = 0
    setOption(c, "model", "small")
    const afterModel = await c.until((m) => m.type === "session")
    assert.equal(cur(afterModel, "model"), "small")
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /agent default, model small, effort none\)$/)

    c.messages.length = 0
    setOption(c, "model", "big")
    await c.until((m) => m.type === "session")
    c.messages.length = 0
    // Agent "fast" brings its own model; the UI is told about both changes.
    setOption(c, "agent", "fast")
    await c.until((m) => m.type === "session" && cur(m, "agent") === "fast")
    const last = () => c.messages.filter((m) => m.type === "session").at(-1)
    assert.equal(cur(last(), "model"), "small")
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /agent fast, model small, effort none\)$/)
    c.socket.close()
  })

  test("unknown agents and models are rejected and the session keeps working", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    setOption(c, "model", "nope")
    await c.until((m) => m.type === "error" && /"nope" is not available for (M|m)odel/.test(m.message))
    setOption(c, "agent", "nope")
    await c.until((m) => m.type === "error" && /"nope" is not available for Agent/.test(m.message))
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /session s1,/)
    c.socket.close()
  })

  test("set_option changes the effort; the levels follow the model", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    setOption(c, "effort", "high")
    const high = await c.until((m) => m.type === "session" && cur(m, "effort") === "high")
    assert.equal(list(high, "effort").length, 3)
    c.prompt("hi")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /model big, effort high\)$/)

    // "small" has no effort levels: the list empties with the model change.
    c.messages.length = 0
    setOption(c, "model", "small")
    const small = await c.until((m) => m.type === "session" && cur(m, "model") === "small")
    assert.deepEqual([list(small, "effort"), cur(small, "effort")], [[], null])
    // The UI has no effort picker then; a stale request is rejected.
    send(c, { type: "set_option", optionId: "effort", value: "high" })
    await c.until((m) => m.type === "error" && /Unknown setting "effort"/.test(m.message))
    c.socket.close()
  })

  test("an agent switch that changes the model clears the efforts until the agent reports them", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    setOption(c, "model", "small")
    await c.until((m) => m.type === "session" && cur(m, "model") === "small")
    c.messages.length = 0
    setOption(c, "agent", "deep") // brings model "big"
    const switched = await c.until((m) => m.type === "session" && cur(m, "model") === "big")
    assert.deepEqual([list(switched, "effort"), cur(switched, "effort")], [[], null])

    // The metadata that comes with the next prompt fills them in.
    c.prompt("hi")
    const known = await c.until((m) => m.type === "session" && list(m, "effort").length === 3)
    assert.equal(cur(known, "effort"), "medium")
    await c.until((m) => m.type === "turn_end")
    c.socket.close()
  })

  test("set_option rejects unknown values and keeps the session", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    c.messages.length = 0
    setOption(c, "effort", "ultra")
    await c.until((m) => m.type === "error" && /"ultra" is not available/.test(m.message))
    // The real state follows, so the UI (which already shows "ultra") goes back.
    const after = await c.until((m) => m.type === "session")
    assert.equal(cur(after, "effort"), "medium")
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

  test("a subagent's work is routed to it; its settings and unknown sessions are dropped", async () => {
    const c = await open(server)
    c.prompt("subagent")
    await c.until((m) => m.type === "turn_end")
    const states = c.messages.filter((m) => m.type === "subagent")
    const id = states[0].id
    assert.deepEqual(states[0], {
      type: "subagent",
      id,
      parent: null,
      title: "Find the config",
      description: "Explore",
      state: "running",
      stopReason: null,
      error: null,
      canCancel: true,
      task: null,
      result: null,
    })
    const last = states.at(-1)
    assert.deepEqual(
      [last.state, last.stopReason, last.task, last.result],
      ["idle", "end_turn", "Find where the config is read.", "It is read in config.ts."]
    )
    // The task and the result each come once (the copy on the child's session is not used).
    assert.equal(states.length, 4)
    // The child's own work carries its id; the parent's does not.
    const thoughts = c.messages.filter((m) => m.type === "agent_thought")
    assert.deepEqual(
      thoughts.map((m) => [m.text, m.subagent]),
      [
        ["Asking a helper.", undefined],
        ["Looking around.", id],
      ]
    )
    const calls = c.messages.filter((m) => m.type === "tool_call")
    assert.deepEqual(
      calls.map((m) => [m.title, m.status, m.subagent]),
      [
        ["Read config.ts", "pending", id],
        ["Read config.ts", "completed", id],
      ]
    )
    // The parent's reply only: nothing of the unknown session, the child's model not taken.
    assert.equal(textOf(c.messages), "The helper found it.")
    assert.ok(!c.messages.some((m) => m.type === "session" && cur(m, "model") === "tiny"))
    c.socket.close()
  })

  test("Claude Code's answer to a background launch is not taken as the subagent's result", async () => {
    const c = await open(server)
    c.prompt("subagent-background")
    await c.until((m) => m.type === "turn_end")
    const results = c.messages.filter((m) => m.type === "subagent").map((m) => m.result)
    assert.ok(results.every((r) => r === null || !r.startsWith("Async")), JSON.stringify(results))
    assert.equal(results.at(-1), "It is read in config.ts.")
    c.socket.close()
  })

  test("a subagent's permission request carries its id; the answer goes back to it", async () => {
    const c = await open(server)
    c.prompt("subagent-permission")
    const request = await c.until((m) => m.type === "permission_request")
    const child = c.messages.find((m) => m.type === "subagent").id
    assert.deepEqual([request.subagent, request.command], [child, "ls"])
    assert.ok(c.messages.some((m) => m.type === "subagent" && m.state === "requires_action"))
    c.socket.send(JSON.stringify({ type: "permission_response", id: request.id, optionId: "allow_once" }))
    await c.until((m) => m.type === "turn_end")
    const childText = c.messages.filter((m) => m.type === "agent_text" && m.subagent === child)
    assert.deepEqual(childText.map((m) => m.text), ["child outcome: allow_once"])
    c.socket.close()
  })

  test("cancel_subagent stops only that subagent; the reply goes on", async () => {
    const c = await open(server)
    c.prompt("subagent-slow")
    const step = await c.until((m) => m.type === "agent_thought" && m.text === "step 3 ")
    c.socket.send(JSON.stringify({ type: "cancel_subagent", id: step.subagent }))
    const end = await c.until((m) => m.type === "turn_end")
    assert.equal(end.stopReason, "end_turn")
    const last = c.messages.filter((m) => m.type === "subagent").at(-1)
    assert.deepEqual([last.id, last.state, last.stopReason], [step.subagent, "idle", "cancelled"])
    assert.ok(!c.messages.some((m) => m.text === "step 400 "))
    assert.equal(textOf(c.messages), "after cancel")
    // A bad message is an error.
    c.socket.send(JSON.stringify({ type: "cancel_subagent" }))
    await c.until((m) => m.type === "error" && /cancel_subagent/.test(m.message))
    c.socket.close()
  })

  test("the agent's slash commands are forwarded", async () => {
    const c = await open(server)
    c.prompt("commands")
    const { commands } = await c.until((m) => m.type === "commands")
    assert.deepEqual(commands, [
      { name: "review", description: "Review the changes", hint: "what" },
      { name: "compact", description: "Shorten the conversation", hint: null },
    ])
    c.socket.close()
  })

  test("Kiro gets /compact in its commands, run with its own compact method", async () => {
    const c = await open(server)
    c.prompt("skills", "v3")
    const { commands } = await c.until((m) => m.type === "commands")
    assert.deepEqual(
      commands.map((x) => x.name),
      ["a-skill", "compact"]
    )
    await c.until((m) => m.type === "turn_end")
    c.messages.length = 0
    c.prompt("/compact", "v3")
    await c.until((m) => m.type === "turn_end")
    // Not sent as a prompt (the fake agent would echo it).
    assert.equal(textOf(c.messages), "Compacted: the conversation goes on from a summary.")
    c.socket.close()
  })

  test("attached images go to the agent; other files are refused", async () => {
    const c = await open(server)
    const prompt = (images) =>
      c.socket.send(JSON.stringify({ type: "prompt", connectorId: "fake", text: "look", images }))
    prompt([{ mimeType: "image/png", data: "aGk=" }])
    await c.until((m) => m.type === "turn_end")
    assert.equal(textOf(c.messages), "saw image/png aGk=")
    prompt([{ mimeType: "text/html", data: "aGk=" }])
    await c.until((m) => m.type === "error" && /Attach at most/.test(m.message))
    c.socket.close()
  })

  test("the plan and the context usage are forwarded", async () => {
    const c = await open(server)
    c.prompt("plan")
    const plan = await c.until((m) => m.type === "plan")
    assert.deepEqual(
      plan.entries.map((e) => e.status),
      ["completed", "in_progress", "pending"]
    )
    const usage = await c.until((m) => m.type === "usage")
    assert.deepEqual([usage.used, usage.size, usage.cost], [170000, 200000, { amount: 0.5, currency: "USD" }])
    c.socket.close()
  })

  test("the last context use of a session is shown again when it is opened", async () => {
    const c = await open(server)
    c.prompt("plan", "v3")
    await c.until((m) => m.type === "turn_end")
    const { sessionId } = c.lastSession
    send(c, { type: "new_session", connectorId: "v3" })
    await c.until((m) => m.type === "session" && m.sessionId !== sessionId)
    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "v3", sessionId })
    // The fake agent, like Claude Code, reports none when a session is loaded.
    const usage = await c.until((m) => m.type === "usage")
    assert.deepEqual([usage.percent, usage.used, usage.size], [85, 170000, 200000])
    c.socket.close()
  })

  test("the plan's limits are forwarded; a reached limit keeps the session", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    const quota = await c.until((m) => m.type === "quota")
    assert.equal(quota.connectorId, "v3")
    assert.deepEqual(
      quota.pools[0].meters.map((m) => [m.label, m.usedPercent]),
      [
        ["5-hour limit", 85],
        ["Weekly limit", 20],
      ]
    )
    const { sessionId } = await c.until((m) => m.type === "session")
    c.prompt("limit", "v3")
    const error = await c.until((m) => m.type === "error")
    assert.match(error.message, /usage limit of your plan is reached/)
    assert.equal(error.resetsAt, "2030-01-01T10:00:00.000Z")
    c.messages.length = 0
    c.prompt("hi", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`session ${sessionId}`))
    c.socket.close()
  })

  test("Kiro's context usage and credits are forwarded as usage", async () => {
    const c = await open(server)
    c.prompt("kiro-usage")
    const usage = await c.until((m) => m.type === "usage" && m.cost)
    assert.deepEqual(
      [usage.percent, usage.used, usage.cost],
      [12.5, null, { amount: 0.25, currency: "credits" }]
    )
    c.socket.close()
  })

  test("messages sent during a reply are queued, sent after it, and can be removed", async () => {
    const c = await open(server)
    c.prompt("slow")
    await c.until((m) => m.type === "agent_text")
    c.prompt("first")
    c.prompt("never")
    const queue = await c.until((m) => m.type === "queue" && m.items.length === 2)
    c.socket.send(JSON.stringify({ type: "remove_queued", id: queue.items[1].id }))
    await c.until((m) => m.type === "queued_sent" && m.text === "first")
    await c.until((m) => m.type === "agent_text" && m.text.startsWith("first"))
    assert.ok(!c.messages.some((m) => m.type === "queued_sent" && m.text === "never"))
    c.socket.close()
  })

  test("stopping gives the queued messages back", async () => {
    const c = await open(server)
    c.prompt("slow")
    await c.until((m) => m.type === "agent_text")
    c.prompt("later")
    await c.until((m) => m.type === "queue")
    c.socket.send(JSON.stringify({ type: "cancel" }))
    const back = await c.until((m) => m.type === "queue_returned")
    assert.deepEqual(back.items.map((i) => i.text), ["later"])
    assert.ok(!c.messages.some((m) => m.type === "queued_sent"))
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

  test("V3 config options: every select option is reported", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    const session = await c.until((m) => m.type === "session")
    assert.deepEqual(
      [list(session, "agent").map((a) => a.id), cur(session, "agent")],
      [["default", "fast", "deep"], "default"]
    )
    assert.deepEqual([list(session, "model").map((m) => m.id), cur(session, "model")], [["big", "small"], "big"])
    assert.deepEqual(
      [list(session, "effort").map((e) => e.id), cur(session, "effort")],
      [["low", "medium", "high"], "medium"]
    )
    assert.equal(list(session, "model")[0].name, "BIG") // names from the options
    // Every select option, in the agent's order, labelled by the agent; also ones without a
    // category (Kiro's autopilot, Claude Code's agent).
    assert.deepEqual(
      session.options.map((o) => [o.id, o.name, o.category]),
      [
        ["mode", "mode", "mode"],
        ["model", "model", "model"],
        ["effortLevel", "effortLevel", "thought_level"],
        ["autopilot", "autopilot", null],
      ]
    )
    c.socket.close()
  })

  test("V3 config options: an option without a category is changed and kept for a new session", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    const first = await c.until((m) => m.type === "session")
    const autopilot = (m) => m.options.find((o) => o.id === "autopilot")?.currentId
    assert.equal(autopilot(first), "on")
    send(c, { type: "set_option", optionId: "autopilot", value: "off" })
    await c.until((m) => m.type === "session" && autopilot(m) === "off")
    send(c, { type: "new_session", connectorId: "v3" })
    await c.until(
      (m) => m.type === "session" && m.sessionId !== first.sessionId && autopilot(m) === "off"
    )
    send(c, { type: "set_option", optionId: "autopilot", value: "on" })
    await c.until((m) => m.type === "session" && autopilot(m) === "on")
    c.socket.close()
  })

  test("V3 config options: changes go through set_config_option; effort follows the model", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    await c.until((m) => m.type === "session")
    const last = () => c.messages.filter((m) => m.type === "session").at(-1)

    setOption(c, "effort", "high")
    await c.until((m) => m.type === "session" && cur(m, "effort") === "high")
    setOption(c, "model", "small") // no effort levels
    await c.until((m) => m.type === "session" && cur(m, "model") === "small")
    assert.deepEqual([list(last(), "effort"), cur(last(), "effort")], [[], null])

    setOption(c, "agent", "deep") // brings model "big" back
    await c.until((m) => m.type === "session" && cur(m, "agent") === "deep" && cur(m, "model") === "big")
    assert.equal(list(last(), "effort").length, 3)

    c.messages.length = 0
    c.prompt("hi", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /agent deep, model big, effort high\)$/)
    setOption(c, "model", "nope")
    await c.until((m) => m.type === "error" && /"nope" is not available for (M|m)odel/.test(m.message))
    c.socket.close()
  })

  test("V3 sessions: stored on the first prompt, new_session starts another, open_session replays one", async () => {
    // A folder of its own, to tell its sessions from those of other tests (all are listed).
    const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-sessions-")))
    const here = (list) => list.sessions.filter((s) => s.cwd === folder)
    const c = await open(server)
    // Sent right after hello, without starting an agent.
    await c.until((m) => m.type === "sessions")
    send(c, { type: "set_cwd", path: folder })
    await c.until((m) => m.type === "cwd")
    send(c, { type: "start", connectorId: "v3" })
    const first = await c.until((m) => m.type === "session")

    c.messages.length = 0
    c.prompt("first question\nmore lines", "v3")
    // Listed when the prompt is sent, without a title until a reply names it (the agent's own
    // title, here the prompt, is not used).
    let list = await c.until((m) => m.type === "sessions" && here(m).length === 1)
    assert.deepEqual(here(list).map((s) => [s.connectorId, s.id, s.title]), [
      ["v3", first.sessionId, null],
    ])
    await c.until((m) => m.type === "turn_end")
    list = await c.until((m) => m.type === "sessions" && here(m)[0]?.preview)
    assert.equal(here(list)[0].title, null)
    assert.match(here(list)[0].updatedAt, /^\d{4}-\d\d-\d\dT/)
    // The opening of the last reply; no branch outside a repository.
    assert.match(here(list)[0].preview, /^echo: first question/)
    assert.equal(here(list)[0].branch, null)

    setOption(c, "effort", "high")
    await c.until((m) => m.type === "session" && cur(m, "effort") === "high")
    c.messages.length = 0
    send(c, { type: "new_session", connectorId: "v3" })
    assert.equal((await c.until((m) => m.type === "conversation")).sessionId, null)
    // New session, same effort; not listed while it is empty.
    const second = await c.until(
      (m) => m.type === "session" && m.sessionId !== first.sessionId && cur(m, "effort") === "high"
    )

    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "v3", sessionId: first.sessionId })
    assert.equal((await c.until((m) => m.type === "conversation")).sessionId, first.sessionId)
    await c.until((m) => m.type === "session" && m.sessionId === first.sessionId)
    const replay = c.messages.filter((m) => m.type === "user_text" || m.type === "agent_text")
    assert.deepEqual(replay.map((m) => m.type), ["user_text", "agent_text"])
    // Kiro's own startup tool call is part of the saved history, but not shown.
    assert.deepEqual(c.messages.filter((m) => m.type === "tool_call"), [])
    assert.equal(replay[0].text, "first question\nmore lines")
    assert.match(replay[1].text, /^echo: first question/)

    c.messages.length = 0
    c.prompt("again", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`session ${first.sessionId}`))
    list = await c.until((m) => m.type === "sessions")
    assert.deepEqual(here(list).map((s) => s.id), [first.sessionId])
    assert.ok(!here(list).some((s) => s.id === second.sessionId))
    assert.equal(c.messages.filter((m) => m.type === "error").length, 0)
    c.socket.close()
    await rm(folder, { recursive: true, force: true })
  })

  /** The conversation's messages in order, as "user <text>", "agent", "fork <point>". */
  const turnsOf = (messages) =>
    messages.flatMap((m) =>
      m.type === "user_text"
        ? [`user ${m.text}`]
        : m.type === "agent_text" && m.text !== "echo: "
          ? ["agent"]
          : m.type === "fork_point"
            ? [`fork ${m.point}`]
            : []
    )

  /** Sends three prompts to a new session of the connector, in a folder of its own. */
  async function threeTurns(connectorId) {
    const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-fork-")))
    const c = await open(server)
    await c.until((m) => m.type === "hello")
    send(c, { type: "set_cwd", path: folder })
    await c.until((m) => m.type === "cwd")
    for (const word of ["one", "two", "three"]) {
      const ends = c.messages.filter((m) => m.type === "turn_end").length
      c.prompt(word, connectorId)
      await c.until(() => c.messages.filter((m) => m.type === "turn_end").length === ends + 1)
    }
    return { c, folder, sessionId: c.lastSession.sessionId }
  }

  /** Forks the conversation on screen at `point`; resolves with the replayed fork. */
  async function fork(c, point, sourceId) {
    c.messages.length = 0
    send(c, { type: "fork", point })
    const conversation = await c.until((m) => m.type === "conversation")
    assert.notEqual(conversation.sessionId, sourceId)
    await c.until((m) => m.type === "session" && m.sessionId === conversation.sessionId)
    return { sessionId: conversation.sessionId, turns: turnsOf(c.messages) }
  }

  test("fork at a session cursor (like Claude Code): live and after the session is opened again", async () => {
    const { c, folder, sessionId } = await threeTurns("fork-cursors")
    // A fork point after each turn, live.
    assert.deepEqual(c.messages.filter((m) => m.type === "fork_point").map((m) => m.point), [0, 1, 2])
    send(c, { type: "rename_session", connectorId: "fork-cursors", sessionId, title: "Numbers" })
    await c.until((m) => m.type === "sessions" && m.sessions.some((s) => s.title === "Numbers"))

    // At the cursor after the first reply: the fork holds the first turn only, and is listed.
    const first = await fork(c, 0, sessionId)
    assert.deepEqual(first.turns, ["user one", "agent", "fork 0"])
    const list = await c.until((m) => m.type === "sessions" && m.sessions.some((s) => s.id === first.sessionId))
    const listed = list.sessions.find((s) => s.id === first.sessionId)
    assert.equal(listed.title, "Numbers (fork)")
    assert.equal(listed.cwd, folder)
    // It goes on from there.
    c.messages.length = 0
    c.prompt("four", "fork-cursors")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`echo: four \\(session ${first.sessionId}`))

    // The original, opened again: its replay has a fork point after each turn (cursors before the
    // next message, and one at the end).
    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "fork-cursors", sessionId })
    await c.until((m) => m.type === "session" && m.sessionId === sessionId)
    assert.deepEqual(turnsOf(c.messages), [
      "user one", "agent", "fork 0", "user two", "agent", "fork 1", "user three", "agent", "fork 2",
    ])
    const second = await fork(c, 1, sessionId)
    assert.deepEqual(second.turns, ["user one", "agent", "fork 0", "user two", "agent", "fork 1"])
    assert.equal(c.messages.filter((m) => m.type === "error").length, 0)
    c.socket.close()
    await rm(folder, { recursive: true, force: true })
  })

  test("fork at Kiro's message ids: stored, and found again in a replay", async () => {
    const { c, folder, sessionId } = await threeTurns("fork-kiro")
    assert.deepEqual(c.messages.filter((m) => m.type === "fork_point").map((m) => m.point), [0, 1, 2])
    // Kiro names the messages only live: Tango keeps the ids.
    const storedIds = async (id) => {
      for (let i = 0; ; i++) {
        const file = JSON.parse(readFileSync(path.join(state, "tango-sessions.json"), "utf8"))
        const ids = file.sessions.find((s) => s.sessionId === id)?.messageIds
        if (ids || i === 50) return ids
        await new Promise((r) => setTimeout(r, 20))
      }
    }
    assert.equal((await storedIds(sessionId)).length, 3)

    // Opened again: the replay names no ids, the stored ones are found by the messages' text.
    send(c, { type: "new_session", connectorId: "fork-kiro" })
    await c.until((m) => m.type === "session" && m.sessionId !== sessionId)
    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "fork-kiro", sessionId })
    await c.until((m) => m.type === "session" && m.sessionId === sessionId)
    assert.deepEqual(turnsOf(c.messages), [
      "user one", "agent", "fork 0", "user two", "agent", "fork 1", "user three", "agent", "fork 2",
    ])
    const forked = await fork(c, 1, sessionId)
    assert.deepEqual(forked.turns, ["user one", "agent", "fork 0", "user two", "agent", "fork 1"])
    // The fork keeps the ids of its messages, so it can be forked again.
    assert.deepEqual(await storedIds(forked.sessionId), (await storedIds(sessionId)).slice(0, 2))
    const again = await fork(c, 0, forked.sessionId)
    assert.deepEqual(again.turns, ["user one", "agent", "fork 0"])

    // A point with no turn: refused, the session stays.
    c.messages.length = 0
    send(c, { type: "fork", point: 7 })
    await c.until((m) => m.type === "error" && /cannot be forked/.test(m.message))
    c.prompt("still here", "fork-kiro")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`session ${again.sessionId}`))
    c.socket.close()
    await rm(folder, { recursive: true, force: true })
  })

  test("no fork while the reply runs", async () => {
    const c = await open(server)
    c.prompt("slow", "fork-cursors")
    await c.until((m) => m.type === "agent_text")
    send(c, { type: "fork", point: 0 })
    await c.until((m) => m.type === "error" && /Wait for the reply/.test(m.message))
    send(c, { type: "cancel" })
    await c.until((m) => m.type === "turn_end")
    c.socket.close()
  })

  test("model lists: saved from a session, refreshed with a process of their own", async () => {
    const c = await open(server)
    await c.until((m) => m.type === "models")
    // A session's models are saved and reported (other tests' sessions may have saved them first).
    send(c, { type: "start", connectorId: "v3" })
    await c.until((m) => m.type === "session")
    const saved = await c.until((m) => m.type === "models" && m.agents.v3)
    assert.deepEqual(saved.agents.v3.choices.map((m) => m.id), ["big", "small"])
    assert.match(saved.agents.v3.updatedAt, /^\d{4}-\d\d-\d\dT/)

    // Refreshed without a session: Kiro V2 style `models`, names and descriptions kept.
    c.messages.length = 0
    send(c, { type: "refresh_lists", connectorId: "fake" })
    const done = await c.until((m) => m.type === "lists_refreshed")
    assert.deepEqual(done, { type: "lists_refreshed", connectorId: "fake" })
    const lists = c.messages.find((m) => m.type === "models")
    assert.deepEqual(lists.agents.fake.choices, [
      { id: "big", name: "Big model" },
      { id: "small", name: "Small model", description: "Cheaper" },
    ])
    // Its agent configs too: Kiro V2 style modes (its agentOption is "mode").
    const agents = c.messages.find((m) => m.type === "agents")
    assert.deepEqual(agents.agents.fake.choices.map((a) => a.id), ["default", "fast", "deep"])
    // The lists survive the server: they are in models.json and agents.json.
    const file = JSON.parse(readFileSync(path.join(state, "tango-models.json"), "utf8"))
    assert.deepEqual(file.agents.fake.choices, lists.agents.fake.choices)
    assert.deepEqual(file.agents.v3.choices.map((m) => m.id), ["big", "small"])
    const agentFile = JSON.parse(readFileSync(path.join(state, "tango-agents.json"), "utf8"))
    assert.deepEqual(agentFile.agents.fake.choices, agents.agents.fake.choices)

    // The session the refresh started is deleted again where the agent can. V3 style: the agent
    // configs are its "mode" config option.
    const stored = () => Object.keys(JSON.parse(readFileSync(path.join(state, "sessions.json"), "utf8")))
    const before = stored()
    c.messages.length = 0
    send(c, { type: "refresh_lists", connectorId: "v3" })
    assert.equal((await c.until((m) => m.type === "lists_refreshed")).error, undefined)
    assert.deepEqual(stored().filter((id) => !before.includes(id)), [])
    const v3Agents = await c.until((m) => m.type === "agents")
    assert.deepEqual(v3Agents.agents.v3.choices.map((a) => a.id), ["default", "fast", "deep"])
    // Without an agentOption, no agent configs.
    c.messages.length = 0
    send(c, { type: "refresh_lists", connectorId: "env" })
    assert.equal((await c.until((m) => m.type === "lists_refreshed" && m.connectorId === "env")).error, undefined)
    const none = c.messages.findLast((m) => m.type === "agents")
    assert.deepEqual(none.agents.env.choices, [])

    // An agent that cannot start: the answer says why.
    send(c, { type: "refresh_lists", connectorId: "missing" })
    const failed = await c.until((m) => m.type === "lists_refreshed" && m.connectorId === "missing")
    assert.match(failed.error, /not installed/)
    c.socket.close()
  })

  test("app settings: sent with hello, stored in settings.json, shared with other connections", async () => {
    const settingsFile = path.join(state, "tango-settings.json")
    const a = await open(server)
    const hello = await a.until((m) => m.type === "hello")
    assert.equal(typeof hello.settings, "object")
    const b = await open(server)
    await b.until((m) => m.type === "hello")

    send(a, {
      type: "set_settings",
      settings: {
        theme: "dark",
        favouriteModels: { kiro: ["claude-opus-5.5"] },
        interactiveReplies: false,
        keybinds: { search: "Meta+KeyP", terminal: "", git: 5 },
        codeSize: 13,
        // Not settings, or not in their shape: dropped.
        unknown: 1,
        notifications: "maybe",
      },
    })
    // The other connection hears of it too.
    const heard = await b.until((m) => m.type === "settings" && m.settings.theme === "dark")
    assert.deepEqual(heard.settings.favouriteModels, { kiro: ["claude-opus-5.5"] })
    assert.equal(heard.settings.interactiveReplies, false)
    // Keys of actions: a key or "" for none; a value that is no text is dropped.
    assert.deepEqual(heard.settings.keybinds, { search: "Meta+KeyP", terminal: "" })
    assert.equal(heard.settings.codeSize, 13)
    assert.equal(heard.settings.unknown, undefined)
    assert.equal(heard.settings.notifications, undefined)

    // A later change keeps the earlier ones.
    send(a, { type: "set_settings", settings: { autoApprove: { kinds: ["read"], mcp: {} }, lastConnector: "v3" } })
    const both = await a.until((m) => m.type === "settings" && m.settings.lastConnector === "v3")
    assert.equal(both.settings.theme, "dark")
    assert.deepEqual(both.settings.autoApprove, { kinds: ["read"], mcp: {} })

    // In the file, and with hello of a new connection (as after a restart).
    const file = JSON.parse(readFileSync(settingsFile, "utf8"))
    assert.equal(file.theme, "dark")
    assert.equal(file.lastConnector, "v3")
    const c = await open(server)
    assert.deepEqual((await c.until((m) => m.type === "hello")).settings, both.settings)

    // A change another server made to the file is kept: each change reads it again.
    await writeFile(settingsFile, JSON.stringify({ ...file, theme: "light" }))
    send(a, { type: "set_settings", settings: { notifications: "on" } })
    const merged = await a.until((m) => m.type === "settings" && m.settings.notifications === "on")
    assert.equal(merged.settings.theme, "light")
    for (const s of [a, b, c]) s.socket.close()
  })

  test("sessions can be renamed and deleted, also from the agent's history", async () => {
    const c = await open(server)
    const send = (message) => c.socket.send(JSON.stringify(message))
    c.prompt("to be deleted", "v3")
    await c.until((m) => m.type === "turn_end")
    const { sessionId } = c.lastSession
    const mine = (m) => m.type === "sessions" && m.sessions.find((s) => s.id === sessionId)
    send({ type: "rename_session", connectorId: "v3", sessionId, title: "My name" })
    await c.until((m) => mine(m)?.title === "My name")
    // The fake agent may be rewriting the file: read it again a little later until it is whole.
    const saved = async () => {
      for (let i = 0; ; i++) {
        try {
          return JSON.parse(readFileSync(path.join(state, "sessions.json"), "utf8"))
        } catch (error) {
          if (i === 20) throw error
          await new Promise((r) => setTimeout(r, 20))
        }
      }
    }
    assert.ok((await saved())[sessionId])
    c.messages.length = 0
    send({ type: "delete_session", connectorId: "v3", sessionId })
    // The one on screen is replaced by a new one.
    await c.until((m) => m.type === "conversation" && m.sessionId === null)
    await c.until((m) => m.type === "session" && m.sessionId !== sessionId)
    assert.ok(!mine(c.messages.findLast((m) => m.type === "sessions")))
    for (let i = 0; i < 100 && (await saved())[sessionId]; i++) await new Promise((r) => setTimeout(r, 50))
    assert.equal((await saved())[sessionId], undefined)
    c.socket.close()
  })

  test("set_cwd with a saved session open starts a new one there; the first stays in its folder", async () => {
    const one = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-one-")))
    const two = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-two-")))
    const c = await open(server)
    send(c, { type: "set_cwd", path: one })
    await c.until((m) => m.type === "cwd")
    send(c, { type: "start", connectorId: "v3" })
    const { sessionId } = await c.until((m) => m.type === "session")
    c.prompt("in one", "v3")
    await c.until((m) => m.type === "turn_end")
    setOption(c, "effort", "high")
    await c.until((m) => m.type === "session" && cur(m, "effort") === "high")

    c.messages.length = 0
    send(c, { type: "set_cwd", path: two })
    assert.equal((await c.until((m) => m.type === "cwd")).path, two)
    await c.until((m) => m.type === "conversation" && m.sessionId === null)
    // Another session, with the same effort.
    const next = await c.until((m) => m.type === "session" && m.sessionId !== sessionId && cur(m, "effort") === "high")
    c.prompt("in two", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`in two \\(session ${next.sessionId}, cwd ${two},`))
    assert.doesNotMatch(textOf(c.messages), /The working directory is now/)
    // The first one is still in its folder.
    const list = await c.until((m) => m.type === "sessions" && m.sessions.some((s) => s.id === next.sessionId))
    assert.equal(list.sessions.find((s) => s.id === sessionId)?.cwd, one)
    c.socket.close()
    await rm(one, { recursive: true, force: true })
    await rm(two, { recursive: true, force: true })
  })

  describe("background sessions", () => {
    let folder
    before(async () => {
      folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-background-")))
    })
    after(() => rm(folder, { recursive: true, force: true }))
    const state = (list, id) => list.sessions.find((s) => s.id === id)?.state ?? null

    /** A V3 session in the folder that has been prompted (so it is stored), and its id. */
    async function started(c, text) {
      send(c, { type: "set_cwd", path: folder })
      await c.until((m) => m.type === "cwd")
      send(c, { type: "start", connectorId: "v3" })
      const { sessionId } = await c.until((m) => m.type === "session")
      c.messages.length = 0
      c.prompt(text, "v3")
      return sessionId
    }

    test("a replying session works on while another is open, and ends with its reply", async () => {
      const c = await open(server)
      const first = await started(c, "slow") // 2 s of chunks
      await c.until((m) => m.type === "agent_text")
      assert.equal(state(await c.until((m) => m.type === "sessions" && state(m, first)), first), "running")
      // A new session while it replies; nothing of the first one is sent any more.
      c.messages.length = 0
      send(c, { type: "new_session", connectorId: "v3" })
      await c.until((m) => m.type === "session" && m.sessionId !== first)
      const shown = c.messages.length
      await new Promise((resolve) => setTimeout(resolve, 300))
      assert.ok(!c.messages.slice(shown).some((m) => m.type === "agent_text"), "the background reply is not shown")
      // When its reply ends it is closed (not live any more).
      const done = await c.until((m) => m.type === "sessions" && m.sessions.some((s) => s.id === first) && state(m, first) === null && c.messages.indexOf(m) >= shown, 5000)
      assert.equal(state(done, first), null)
      assert.ok(!c.messages.some((m) => m.type === "turn_end"), "its turn_end is not shown either")
      c.socket.close()
    })

    test("a session whose reply ends in the background is unread until it is opened", async () => {
      const c = await open(server)
      const first = await started(c, "slow")
      await c.until((m) => m.type === "agent_text")
      send(c, { type: "new_session", connectorId: "v3" })
      await c.until((m) => m.type === "session" && m.sessionId !== first)
      const unread = (list) => list.sessions.find((s) => s.id === first)?.unread
      const done = await c.until((m) => m.type === "sessions" && unread(m) === true, 5000)
      assert.equal(state(done, first), null)
      // Opened: seen.
      c.messages.length = 0
      send(c, { type: "open_session", connectorId: "v3", sessionId: first })
      await c.until((m) => m.type === "sessions" && unread(m) === false)
      // A turn that ends on screen leaves it read.
      await c.until((m) => m.type === "session" && m.sessionId === first)
      c.messages.length = 0
      c.prompt("again", "v3")
      await c.until((m) => m.type === "turn_end")
      const after = await c.until((m) => m.type === "sessions" && m.sessions.some((s) => s.id === first) && state(m, first) === null)
      assert.equal(unread(after), false)
      c.socket.close()
    })

    test("coming back while it replies shows what happened and goes on live", async () => {
      const c = await open(server)
      const first = await started(c, "slow")
      await c.until((m) => m.type === "agent_text")
      send(c, { type: "new_session", connectorId: "v3" })
      await c.until((m) => m.type === "session" && m.sessionId !== first)
      await new Promise((resolve) => setTimeout(resolve, 300))
      c.messages.length = 0
      send(c, { type: "open_session", connectorId: "v3", sessionId: first })
      assert.equal((await c.until((m) => m.type === "conversation")).sessionId, first)
      await c.until((m) => m.type === "turn_start")
      const before = c.messages.slice(0, c.messages.findIndex((m) => m.type === "session"))
      assert.deepEqual(before.filter((m) => m.type === "user_text").map((m) => m.text), ["slow"])
      const replayed = before.filter((m) => m.type === "agent_text").length
      assert.ok(replayed > 5, `the chunks so far are shown again (${replayed})`)
      // It was not loaded again: the same agent goes on and finishes live.
      await c.until((m) => m.type === "turn_end", 5000)
      assert.match(textOf(c.messages), /chunk 1 .*chunk 40 $/)
      c.socket.close()
    })

    test("a permission request waits in the background for the user to come back", async () => {
      const c = await open(server)
      const first = await started(c, "permission")
      const asked = await c.until((m) => m.type === "permission_request")
      send(c, { type: "new_session", connectorId: "v3" })
      await c.until((m) => m.type === "session" && m.sessionId !== first)
      assert.ok(!c.messages.some((m) => m.type === "permission_closed"), "the question stays open")
      await c.until((m) => m.type === "sessions" && state(m, first) === "waiting")
      c.messages.length = 0
      send(c, { type: "open_session", connectorId: "v3", sessionId: first })
      const again = await c.until((m) => m.type === "permission_request")
      assert.equal(again.id, asked.id)
      await c.until((m) => m.type === "turn_start")
      send(c, { type: "permission_response", id: asked.id, optionId: "allow_once" })
      await c.until((m) => m.type === "turn_end")
      assert.match(textOf(c.messages), /selected allow_once/)
      c.socket.close()
    })
  })

  test("open_session shows the stored transcript at once, then the agent starts out of sight", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    const { sessionId } = await c.until((m) => m.type === "session")
    c.prompt("remember me", "v3")
    await c.until((m) => m.type === "turn_end")
    c.socket.close()

    const d = await open(server)
    await d.until((m) => m.type === "sessions")
    d.messages.length = 0
    send(d, { type: "open_session", connectorId: "v3", sessionId })
    await d.until((m) => m.type === "session" && m.sessionId === sessionId)
    const types = d.messages.map((m) => m.type)
    // The copy, then the session: the agent's replay is not sent again, nothing replaced.
    assert.ok(types.indexOf("history_shown") < types.indexOf("session"), types.join(","))
    assert.ok(!types.includes("history_reset"), types.join(","))
    const shown = d.messages.find((m) => m.type === "history").messages
    assert.deepEqual(shown.filter((m) => m.type === "user_text").map((m) => m.text), ["remember me"])
    assert.ok(!d.messages.some((m) => m.type === "user_text" && !m.fromHistory)) // the replay is not sent
    assert.match(textOf(shown), /echo: remember me/)
    d.socket.close()
  })

  test("open_session: a transcript with fewer user messages than the agent's history is replaced", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    const { sessionId } = await c.until((m) => m.type === "session")
    c.prompt("first", "v3")
    await c.until((m) => m.type === "turn_end")
    c.socket.close()
    // As if the session had been used outside Tango: the copy lacks its user message.
    const { TranscriptStore } = await import("../dist/transcript-store.js")
    const store = new TranscriptStore(path.join(state, "transcripts"))
    await store.write("v3", sessionId, [{ type: "agent_text", text: "stale copy" }])

    const d = await open(server)
    await d.until((m) => m.type === "sessions")
    d.messages.length = 0
    send(d, { type: "open_session", connectorId: "v3", sessionId })
    const reset = () => d.messages.findIndex((m) => m.type === "history_reset")
    await d.until((m) => m.type === "history_shown" && reset() !== -1 && d.messages.indexOf(m) > reset())
    const after = d.messages.slice(reset()).find((m) => m.type === "history").messages
    assert.deepEqual(
      after.filter((m) => m.type === "user_text").map((m) => m.text.replace(/^<tango-context>[\s\S]*?<\/tango-context>\s*/, "")),
      ["first"]
    )
    // Stored again from the agent's history: the next opening shows it without a reset.
    d.socket.close()
    const e = await open(server)
    await e.until((m) => m.type === "sessions")
    e.messages.length = 0
    send(e, { type: "open_session", connectorId: "v3", sessionId })
    await e.until((m) => m.type === "session" && m.sessionId === sessionId)
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.ok(!e.messages.some((m) => m.type === "history_reset"))
    e.socket.close()
  })

  test("switch_connector: the conversation goes on with another agent, stored under the new session", async () => {
    const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-switch-")))
    const here = (list) => list.sessions.filter((s) => s.cwd === folder)
    const c = await open(server)
    await c.until((m) => m.type === "sessions")
    send(c, { type: "set_cwd", path: folder })
    await c.until((m) => m.type === "cwd")
    send(c, { type: "start", connectorId: "v3" })
    const first = await c.until((m) => m.type === "session")
    c.prompt("before the switch", "v3")
    await c.until((m) => m.type === "turn_end")
    await c.until((m) => m.type === "sessions" && here(m).length === 1)

    c.messages.length = 0
    send(c, { type: "switch_connector", connectorId: "v3once", modelId: "small" })
    const changed = await c.until((m) => m.type === "connector_changed")
    assert.equal(changed.connectorId, "v3once")
    // The UI keeps the id it knows the session by; the agent session behind it is another one.
    assert.equal(changed.sessionId, first.sessionId)
    const second = await c.until((m) => m.type === "session" && m.connectorId === "v3once" && cur(m, "model") === "small")
    assert.equal(second.sessionId, first.sessionId)
    const stored = JSON.parse(await readFile(path.join(state, "tango-sessions.json"), "utf8")).sessions.find(
      (s) => s.cwd === folder
    )
    assert.equal(stored.connectorId, "v3once")
    assert.equal(stored.tangoId, first.sessionId)
    assert.notEqual(stored.sessionId, first.sessionId)
    const divider = c.messages.find((m) => m.type === "agent_switched")
    assert.deepEqual([divider.connectorId, divider.name], ["v3once", "V3 once"])
    // The conversation stays on screen: no "conversation" message.
    assert.ok(!c.messages.some((m) => m.type === "conversation"))
    // One stored session, now the new agent's; the old one is gone from the list.
    const list = await c.until((m) => m.type === "sessions" && here(m).some((s) => s.connectorId === "v3once"))
    assert.deepEqual(here(list).map((s) => [s.connectorId, s.id]), [["v3once", first.sessionId]])

    // The new agent replies in the same conversation.
    c.messages.length = 0
    c.prompt("after the switch", "v3once")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`session ${stored.sessionId}`))
    assert.equal(c.messages.filter((m) => m.type === "error").length, 0)
    // The new agent got the conversation so far with that first prompt (the fake agent echoes it).
    const told = textOf(c.messages)
    assert.match(told, /This conversation was held with V3 until now\. You are V3 once/)
    assert.ok(told.includes("User: before the switch"))
    assert.ok(told.includes("[the conversation moved to V3 once here]"))
    assert.ok(!told.includes("User: after the switch"))
    // Only once: the next prompt has no record, and the stored session no longer owes it.
    c.messages.length = 0
    c.prompt("and again", "v3once")
    await c.until((m) => m.type === "turn_end")
    assert.ok(!textOf(c.messages).includes("held with"))
    const again = JSON.parse(await readFile(path.join(state, "tango-sessions.json"), "utf8")).sessions.find((s) => s.cwd === folder)
    assert.equal(again.handoverFrom, undefined)
    c.socket.close()

    // Opened later, it shows the whole conversation, not only the new agent's part.
    const d = await open(server)
    await d.until((m) => m.type === "sessions")
    d.messages.length = 0
    send(d, { type: "open_session", connectorId: "v3", sessionId: first.sessionId })
    assert.equal((await d.until((m) => m.type === "conversation")).sessionId, first.sessionId)
    await d.until((m) => m.type === "session" && m.connectorId === "v3once" && m.sessionId === first.sessionId)
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.ok(!d.messages.some((m) => m.type === "history_reset"))
    const shown = d.messages.find((m) => m.type === "history").messages
    assert.deepEqual(
      shown.filter((m) => m.type === "user_text").map((m) => m.text.replace(/^<tango-context>[\s\S]*?<\/tango-context>\s*/, "")),
      ["before the switch", "after the switch", "and again"]
    )
    assert.ok(shown.some((m) => m.type === "agent_switched" && m.connectorId === "v3once"))
    d.socket.close()
    await rm(folder, { recursive: true, force: true })
  })

  test("switch_connector: an agent that does not start leaves the conversation as it was", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    const first = await c.until((m) => m.type === "session")
    c.prompt("stay here", "v3")
    await c.until((m) => m.type === "turn_end")

    c.messages.length = 0
    send(c, { type: "switch_connector", connectorId: "missing", modelId: "x" })
    const error = await c.until((m) => m.type === "error")
    assert.match(error.message, /Could not switch to Missing/)
    const again = await c.until((m) => m.type === "session" && m.connectorId === "v3")
    assert.equal(again.sessionId, first.sessionId)
    assert.ok(!c.messages.some((m) => m.type === "connector_changed"))
    // Still the same agent and session.
    c.messages.length = 0
    c.prompt("still here", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`session ${first.sessionId}`))
    c.socket.close()
  })

  test("switch_connector: refused for the agent the conversation has", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    await c.until((m) => m.type === "session")
    send(c, { type: "switch_connector", connectorId: "v3" })
    assert.match((await c.until((m) => m.type === "error")).message, /already/)
    c.socket.close()
  })

  test("projects: the folders of sessions become projects; a project's folders reach its agents", async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-proj-root-")))
    const extra = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-proj-extra-")))
    const c = await open(server)
    send(c, { type: "set_cwd", path: root })
    await c.until((m) => m.type === "cwd")
    send(c, { type: "start", connectorId: "v3" })
    const { sessionId } = await c.until((m) => m.type === "session")
    c.prompt("first", "v3")
    await c.until((m) => m.type === "turn_end")
    // The session's folder got a project, named after it, without extra folders.
    const listed = await c.until((m) => m.type === "projects" && m.projects.some((p) => p.root === root))
    const project = listed.projects.find((p) => p.root === root)
    assert.equal(project.name, path.basename(root))
    assert.match(textOf(c.messages), /echo: first \(.*effort [a-z]+\)/)
    assert.doesNotMatch(textOf(c.messages), /dirs /)

    // A trusted folder: the next start of a session in the project gets it.
    c.messages.length = 0
    send(c, { type: "add_project_folder", id: project.id, path: extra })
    await c.until((m) => m.type === "projects" && m.projects.find((p) => p.id === project.id)?.folders.includes(extra))
    // The session on screen, idle, starts again with it: the same conversation.
    await c.until((m) => m.type === "session" && m.sessionId === sessionId)
    c.messages.length = 0
    c.prompt("after add", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /echo: after add .*dirs /)
    send(c, { type: "new_session", connectorId: "v3" })
    await c.until((m) => m.type === "session" && m.sessionId !== sessionId)
    c.messages.length = 0
    c.prompt("second", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`dirs ${extra.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))

    // Opening the first session again sends them with session/load too.
    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "v3", sessionId })
    await c.until((m) => m.type === "session" && m.sessionId === sessionId)
    c.messages.length = 0
    c.prompt("third", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /echo: third .*dirs /)

    // Taken out again: the session starts again without it.
    send(c, { type: "remove_project_folder", id: project.id, path: extra })
    await c.until((m) => m.type === "projects" && m.projects.find((p) => p.id === project.id)?.folders.length === 0)
    await c.until((m) => m.type === "session" && m.sessionId === sessionId)
    c.messages.length = 0
    c.prompt("fourth", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /echo: fourth/)
    assert.doesNotMatch(textOf(c.messages), /dirs /)

    // Not deleted while sessions start in it; an empty project gets its own folder.
    send(c, { type: "delete_project", id: project.id })
    assert.match((await c.until((m) => m.type === "error")).message, /sessions first/)
    send(c, { type: "create_project", name: "Scratch work" })
    const made = await c.until((m) => m.type === "projects" && m.projects.some((p) => p.name === "Scratch work"))
    const scratch = made.projects.find((p) => p.name === "Scratch work")
    assert.equal(scratch.own, true)
    assert.equal(scratch.root, path.join(state, "projects", "_projects", "Scratch work"))
    // With a projects folder in the app settings, an empty project goes there.
    const chosen = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-proj-folder-")))
    send(c, { type: "set_settings", settings: { projectsFolder: chosen } })
    await c.until((m) => m.type === "settings" && m.settings.projectsFolder === chosen)
    send(c, { type: "create_project", name: "Elsewhere" })
    const moved = await c.until((m) => m.type === "projects" && m.projects.some((p) => p.name === "Elsewhere"))
    assert.equal(moved.projects.find((p) => p.name === "Elsewhere").root, path.join(chosen, "_projects", "Elsewhere"))
    send(c, { type: "set_settings", settings: { projectsFolder: path.join(state, "projects") } })
    await c.until((m) => m.type === "settings" && m.settings.projectsFolder === path.join(state, "projects"))
    await rm(chosen, { recursive: true, force: true })
    // With open: true the agent then works in the new project.
    send(c, { type: "create_project", name: "Opened", open: true })
    const opened = await c.until((m) => m.type === "cwd" && m.path?.endsWith("/Opened"))
    assert.equal(opened.path, path.join(state, "projects", "_projects", "Opened"))
    // With a folder: the folder is linked; a session there gets it, and the project's files.
    const linked = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-proj-linked-")))
    await writeFile(path.join(linked, "AGENTS.md"), "Linked rules.\n")
    send(c, { type: "create_project", name: "With repo", folder: linked, open: true })
    const withRepo = await c.until((m) => m.type === "cwd" && m.path?.endsWith("/With repo"))
    c.messages.length = 0
    c.prompt("linked", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`dirs ${linked.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))
    assert.match(await readFile(path.join(withRepo.path, ".tango", "linked-instructions.md"), "utf8"), /Linked rules/)
    assert.match(await readFile(path.join(withRepo.path, "CLAUDE.md"), "utf8"), /@\.tango\/linked-instructions\.md/)
    // Its prompts say that the folder it starts in is Tango's.
    c.messages.length = 0
    c.prompt("files-note", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.equal(textOf(c.messages), "behaviour project")
    // A new project starts with a new session: the one on screen stays in its project.
    const linkedSession = c.lastSession.sessionId
    send(c, { type: "create_project", name: "Gone", open: true })
    await c.until((m) => m.type === "cwd" && m.path?.endsWith("/Gone"))
    await c.until((m) => m.type === "session" && m.sessionId !== linkedSession)
    // Deleting the project worked in: on to the one of the newest session.
    const gone = (await c.until((m) => m.type === "projects" && m.projects.some((p) => p.name === "Gone"))).projects.find((p) => p.name === "Gone")
    c.messages.length = 0
    send(c, { type: "delete_project", id: gone.id })
    assert.equal((await c.until((m) => m.type === "cwd")).path, withRepo.path)
    await rm(linked, { recursive: true, force: true })
    // A blank project: its work folder is made in the location and linked; never one that exists.
    const location = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-proj-location-")))
    send(c, { type: "create_project", name: "Fresh work", location })
    const fresh = (await c.until((m) => m.type === "projects" && m.projects.some((p) => p.name === "Fresh work"))).projects.find((p) => p.name === "Fresh work")
    assert.deepEqual(fresh.folders, [path.join(location, "Fresh work")])
    assert.ok((await stat(path.join(location, "Fresh work"))).isDirectory())
    send(c, { type: "create_project", name: "Fresh work", location })
    assert.match((await c.until((m) => m.type === "error" && /exists already/.test(m.message))).message, /Fresh work exists already/)
    // Deleted: Tango's folder of it goes; its work folder stays.
    c.messages.length = 0
    send(c, { type: "delete_project", id: fresh.id })
    await c.until((m) => m.type === "projects" && !m.projects.some((p) => p.id === fresh.id))
    await assert.rejects(stat(fresh.root))
    assert.ok((await stat(path.join(location, "Fresh work"))).isDirectory())
    // The folder of the project files' name is not one a blank project can take.
    send(c, { type: "create_project", name: "_projects", location })
    await c.until((m) => m.type === "error" && /name of the folder of Tango's project files/.test(m.message))
    await rm(location, { recursive: true, force: true })
    c.socket.close()
    await rm(root, { recursive: true, force: true })
    await rm(extra, { recursive: true, force: true })
  })

  test("projects: an agent that tells its model the folders only at the start is told after a restart", async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-once-root-")))
    const extra = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-once-extra-")))
    const c = await open(server)
    send(c, { type: "set_cwd", path: root })
    await c.until((m) => m.type === "cwd")
    c.prompt("first", "v3once")
    const { sessionId } = await c.until((m) => m.type === "session")
    await c.until((m) => m.type === "turn_end")
    const listed = await c.until((m) => m.type === "projects" && m.projects.some((p) => p.root === root))
    const project = listed.projects.find((p) => p.root === root)
    assert.doesNotMatch(textOf(c.messages), /this project has these folders/)

    // Added: the restart has them, and the next prompt names them; the one after does not.
    send(c, { type: "add_project_folder", id: project.id, path: extra })
    const from = c.messages.length
    await c.until((m, i) => m.type === "session" && m.sessionId === sessionId && c.messages.indexOf(m) >= from)
    c.messages.length = 0
    c.prompt("second", "v3once")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), new RegExp(`this project has these folders.*${extra.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))
    c.messages.length = 0
    c.prompt("third", "v3once")
    await c.until((m) => m.type === "turn_end")
    assert.doesNotMatch(textOf(c.messages), /this project has these folders/)

    // A new session is created with them: its model knows them, no note.
    send(c, { type: "new_session", connectorId: "v3once" })
    await c.until((m) => m.type === "session" && m.sessionId !== sessionId)
    c.messages.length = 0
    c.prompt("fresh", "v3once")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /echo: fresh/)
    assert.doesNotMatch(textOf(c.messages), /this project has these folders/)
    c.socket.close()
    await rm(root, { recursive: true, force: true })
    await rm(extra, { recursive: true, force: true })
  })

  test("open_session: an unknown id, a missing folder or a bad message is an error", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    await c.until((m) => m.type === "session")
    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "v3", sessionId: "nope" })
    await c.until((m) => m.type === "error" && /Unknown session "nope"/.test(m.message))
    // A session whose folder was deleted.
    const gone = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-gone-")))
    const d = await open(server)
    send(d, { type: "set_cwd", path: gone })
    await d.until((m) => m.type === "cwd")
    send(d, { type: "start", connectorId: "v3" })
    const { sessionId } = await d.until((m) => m.type === "session")
    d.prompt("hi", "v3") // stored
    await d.until((m) => m.type === "turn_end")
    d.socket.close()
    await rm(gone, { recursive: true, force: true })
    c.messages.length = 0
    // Another connector's session with the same id is another session.
    send(c, { type: "open_session", connectorId: "fake", sessionId })
    await c.until((m) => m.type === "error" && /Unknown session/.test(m.message))
    send(c, { type: "open_session", connectorId: "v3", sessionId })
    await c.until((m) => m.type === "error" && /no longer exists/.test(m.message))
    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "fake" })
    await c.until((m) => m.type === "error" && /Expected/.test(m.message))
    c.socket.close()
  })

  test("git: the branch of the working directory after hello, folder changes and turns", async () => {
    const repo = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-repo-")))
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
    await c.until((m) => m.type === "error" && /No branch "nope"/.test(m.message))
    assert.equal((await c.until((m) => m.type === "git")).branch, "main")

    // Creating a branch: the answer is a branch_result (refusals included), then the new state.
    c.messages.length = 0
    send(c, { type: "create_branch", name: "feat/new" })
    assert.equal((await c.until((m) => m.type === "branch_result")).branch, "feat/new")
    assert.equal((await c.until((m) => m.type === "git")).branch, "feat/new")
    c.messages.length = 0
    send(c, { type: "create_branch", name: "feat/new" })
    assert.match((await c.until((m) => m.type === "branch_result")).error, /already exists/)
    send(c, { type: "create_branch", name: 5 })
    await c.until((m) => m.type === "error" && /Expected/.test(m.message))

    // No remote here: pull and push are refused as answers, and "git" carries the sync state.
    c.messages.length = 0
    send(c, { type: "push" })
    assert.match((await c.until((m) => m.type === "sync_result")).error, /no remote/)
    assert.deepEqual((await c.until((m) => m.type === "git")).sync, { upstream: null, ahead: 0, behind: 0, hasRemote: false })
    send(c, { type: "pull" })
    assert.match((await c.until((m) => m.type === "sync_result" && m.action === "pull")).error, /no upstream/)
    send(c, { type: "fetch" })
    assert.match((await c.until((m) => m.type === "sync_result" && m.action === "fetch")).error, /no remote/)
    assert.deepEqual((await c.until((m) => m.type === "git")).remoteBranches, [])
    c.socket.close()
    await rm(repo, { recursive: true, force: true })
  })

  test("tool calls the agent runs on its own outside a prompt are not forwarded", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "v3" })
    await c.until((m) => m.type === "session")
    await new Promise((resolve) => setTimeout(resolve, 200)) // the fake agent's startup tool call
    assert.deepEqual(c.messages.filter((m) => m.type === "tool_call"), [])
    // Tool calls of a prompt still are.
    c.prompt("tools", "v3")
    await c.until((m) => m.type === "turn_end")
    assert.ok(c.messages.some((m) => m.type === "tool_call" && m.id === "t9"))
    c.socket.close()
  })

  test("changes: live while a reply runs, and get_diff works at the same time", async () => {
    const repo = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-live-")))
    execFileSync("git", ["-C", repo, "init", "--quiet", "--initial-branch=main"])
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "--allow-empty", "-m", "first"])
    const c = await open(server)
    // A folder that is not a repository: no files.
    assert.equal((await c.until((m) => m.type === "changes")).files, null)
    c.messages.length = 0
    send(c, { type: "set_cwd", path: repo })
    assert.deepEqual((await c.until((m) => m.type === "changes")).files, [])

    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    c.messages.length = 0
    c.prompt("write")
    // The agent writes a file and then works on for a second: the file is reported meanwhile.
    const changes = await c.until((m) => m.type === "changes" && m.files?.length === 1)
    assert.deepEqual(
      [changes.files[0].path, changes.files[0].status, changes.files[0].added, changes.files[0].removed],
      ["agent-written.txt", "?", 2, 0]
    )
    assert.equal(c.messages.some((m) => m.type === "turn_end"), false, "the reply is still running")
    // The diff is available during the reply; a failure is an answer, not an error message.
    send(c, { type: "get_diff", path: "agent-written.txt" })
    const diff = await c.until((m) => m.type === "diff" && m.path === "agent-written.txt")
    assert.match(diff.text, /^\+one$/m)
    assert.equal(c.messages.some((m) => m.type === "turn_end"), false, "the reply is still running")
    send(c, { type: "get_diff", path: "nope.txt" })
    assert.match((await c.until((m) => m.type === "diff" && m.path === "nope.txt")).error, /No changes in nope.txt/)
    await c.until((m) => m.type === "turn_end")
    assert.equal(c.messages.filter((m) => m.type === "error").length, 0)

    // Nothing is repeated when nothing changed; refresh_changes sends the state again.
    c.messages.length = 0
    send(c, { type: "refresh_changes" })
    assert.equal((await c.until((m) => m.type === "changes")).files.length, 1)
    c.socket.close()
    await rm(repo, { recursive: true, force: true })
  })

  test("repos: the repositories under the folder are listed, and select_repo points the Git panel at one", async () => {
    const workspace = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-repos-")))
    const a = path.join(workspace, "a")
    const b = path.join(workspace, "group", "b")
    for (const repo of [a, b]) {
      await mkdir(repo, { recursive: true })
      execFileSync("git", ["-C", repo, "init", "--quiet", "--initial-branch=main"])
      execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "--allow-empty", "-m", "first"])
    }
    await writeFile(path.join(b, "new.txt"), "x\ny\n")
    const c = await open(server)
    await c.until((m) => m.type === "changes")
    c.messages.length = 0
    send(c, { type: "set_cwd", path: workspace })
    // The folder is no repository: the first one found is shown.
    const listed = await c.until((m) => m.type === "repos" && m.repos.length === 2)
    assert.deepEqual(
      listed.repos.map((r) => [r.name, r.branch, r.files, r.added]),
      [["a", "main", 0, 0], ["b", "main", 1, 2]]
    )
    assert.equal(listed.selected, a)
    assert.equal((await c.until((m) => m.type === "changes" && m.repo === a)).files.length, 0)

    c.messages.length = 0
    send(c, { type: "select_repo", root: b })
    const changes = await c.until((m) => m.type === "changes" && m.repo === b)
    assert.deepEqual(changes.files.map((f) => f.path), ["new.txt"])
    assert.equal((await c.until((m) => m.type === "repos")).selected, b)
    send(c, { type: "get_diff", path: "new.txt" })
    assert.match((await c.until((m) => m.type === "diff" && m.path === "new.txt")).text, /^\+x$/m)

    // Only repositories of the conversation can be picked.
    send(c, { type: "select_repo", root: os.tmpdir() })
    assert.match((await c.until((m) => m.type === "error")).message, /Not a repository of this conversation/)
    // The Review tab asks any repository of the conversation for a diff.
    assert.deepEqual(listed.repos[1].changes.map((f) => f.path), ["new.txt"])
    send(c, { type: "select_repo", root: a })
    send(c, { type: "get_diff", path: "new.txt", repo: b })
    const fromB = await c.until((m) => m.type === "diff" && m.repo === b)
    assert.match(fromB.text, /^\+y$/m)
    send(c, { type: "get_diff", path: "new.txt", repo: os.tmpdir() })
    assert.match((await c.until((m) => m.type === "diff" && m.repo === os.tmpdir())).error, /Not a repository/)

    // Another folder goes back to the default repository.
    c.messages.length = 0
    send(c, { type: "set_cwd", path: a })
    const back = await c.until((m) => m.type === "repos")
    assert.equal(back.selected, a)
    assert.equal(back.folderRepo, a)
    assert.equal(listed.folderRepo, null, "the workspace folder is in no repository")
    c.socket.close()
    await rm(workspace, { recursive: true, force: true })
  })

  test("repos: a repository deep in the project joins the conversation when the agent edits a file in it", async () => {
    const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-plain-")))
    // Deeper than the scan for repositories under the folder goes.
    const far = path.join(folder, "a", "b", "c", "far")
    await mkdir(far, { recursive: true })
    execFileSync("git", ["-C", far, "init", "--quiet", "--initial-branch=main"])
    const c = await open(server)
    await c.until((m) => m.type === "changes")
    send(c, { type: "set_cwd", path: folder })
    await c.until((m) => m.type === "cwd" && m.path === folder)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    c.messages.length = 0
    c.prompt(`write-to ${path.join(far, "src", "..", "far.txt")}`)
    const repos = await c.until((m) => m.type === "repos" && m.repos.some((r) => r.root === far && r.files === 1))
    assert.equal(repos.folderRepo, null)
    assert.deepEqual(repos.repos.find((r) => r.root === far).changes.map((f) => f.path), ["far.txt"])
    await c.until((m) => m.type === "turn_end")
    // Stored with the session: opened again, it still knows the repository.
    const id = c.lastSession.sessionId
    const storedRepos = () =>
      JSON.parse(readFileSync(path.join(state, "tango-sessions.json"), "utf8")).sessions.find((s) => s.connectorId === "fake" && s.sessionId === id)?.repos
    for (let i = 0; i < 50 && !storedRepos(); i++) await new Promise((resolve) => setTimeout(resolve, 100))
    assert.deepEqual(storedRepos(), [far])
    c.socket.close()
    await rm(folder, { recursive: true, force: true })
  })

  test("files: what the agent wrote and read in the project, get_file, list_dir; kept with the session", async () => {
    const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-docs-")))
    const elsewhere = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-notes-")))
    const source = path.join(folder, "log.txt")
    await writeFile(source, "error at 12:00\n")
    const c = await open(server)
    await c.until((m) => m.type === "changes")
    send(c, { type: "set_cwd", path: folder })
    await c.until((m) => m.type === "cwd" && m.path === folder)
    send(c, { type: "start", connectorId: "v3" })
    await c.until((m) => m.type === "session")
    const spec = path.join(folder, "spec.md")
    const byPath = (m) => Object.fromEntries((m.files ?? []).map((f) => [f.path, f]))
    // A file in a repository has git's marks: it stays out of "files".
    const repo = path.join(folder, "repo")
    await mkdir(repo)
    execFileSync("git", ["-C", repo, "init", "--quiet", "--initial-branch=main"])
    c.messages.length = 0
    c.prompt(`write-to ${path.join(repo, "code.ts")}`, "v3")
    await c.until((m) => m.type === "repos" && m.repos.some((r) => r.root === repo && r.files === 1))
    await c.until((m) => m.type === "turn_end")
    assert.equal(c.messages.some((m) => m.type === "files" && m.files.length > 0), false)
    c.messages.length = 0
    c.prompt(`write-to ${spec}`, "v3")
    const first = byPath(await c.until((m) => m.type === "files" && m.files.length === 1))
    assert.deepEqual(
      [first[spec].name, first[spec].exists, first[spec].size, first[spec].written, first[spec].created],
      ["spec.md", true, 4, true, true]
    )
    await c.until((m) => m.type === "turn_end")
    // Read by a read tool call; written by a shell heredoc (seen by the folder's watch).
    c.messages.length = 0
    c.prompt(`read-file ${source}`, "v3")
    assert.equal(byPath(await c.until((m) => m.type === "files" && m.files.length === 2))[source].read, true)
    await c.until((m) => m.type === "turn_end")
    const notes = path.join(folder, "notes.md")
    c.messages.length = 0
    c.prompt(`shell-write ${notes}`, "v3")
    assert.equal(byPath(await c.until((m) => m.type === "files" && m.files.length === 3))[notes].written, true)
    await c.until((m) => m.type === "turn_end")
    // Outside the project: not followed.
    c.messages.length = 0
    c.prompt(`write-to ${path.join(elsewhere, "far.md")}`, "v3")
    await c.until((m) => m.type === "turn_end")
    await new Promise((r) => setTimeout(r, 300))
    assert.equal(c.messages.some((m) => m.type === "files" && m.files.length > 3), false)

    // The tree: a folder of the project, folders first; one elsewhere is refused.
    send(c, { type: "list_dir", path: folder })
    const listing = await c.until((m) => m.type === "dir_listing" && m.path === folder)
    assert.deepEqual(listing.entries.map((e) => [e.name, e.dir]), [["repo", true], ["log.txt", false], ["notes.md", false], ["spec.md", false]])
    send(c, { type: "list_dir", path: elsewhere })
    assert.match((await c.until((m) => m.type === "dir_listing" && m.path === elsewhere)).error, /Not a folder of this project/)

    // Any file of the project can be read, not one elsewhere.
    send(c, { type: "get_file", path: spec })
    const content = await c.until((m) => m.type === "file_content" && m.path === spec)
    assert.deepEqual([content.text, content.binary, content.truncated], ["far\n", false, false])
    const code = path.join(repo, "code.ts")
    send(c, { type: "get_file", path: code })
    assert.equal((await c.until((m) => m.type === "file_content" && m.path === code)).error, undefined)
    send(c, { type: "get_file", path: path.join(elsewhere, "far.md") })
    assert.match((await c.until((m) => m.type === "file_content" && m.path === path.join(elsewhere, "far.md"))).error, /Not a file of this project/)
    send(c, { type: "get_file", path: "/etc/hosts" })
    assert.match((await c.until((m) => m.type === "file_content" && m.path === "/etc/hosts")).error, /Not a file of this project/)

    // Opened again, the session brings its files back.
    // (The fake agent's V3 sessions have ids of their own; its other ones repeat across tests.)
    const id = c.lastSession.sessionId
    send(c, { type: "new_session", connectorId: "v3" })
    await c.until((m) => m.type === "files" && m.files.length === 0)
    c.messages.length = 0
    send(c, { type: "open_session", connectorId: "v3", sessionId: id })
    await c.until((m) => m.type === "files" && m.files.length === 3)
    c.socket.close()
    for (const dir of [folder, elsewhere]) await rm(dir, { recursive: true, force: true })
  })

  for (const [name, run, flag] of [
    ["written in the folder by a relative path", () => ({ file: "notes.md", command: "echo x > notes.md" }), "written"],
    ["written in the folder by a script that does not name it", () => ({ file: "report.csv", command: "python3 report.py" }), "written"],
    ["written in a subfolder by a script", () => ({ file: "out/report.csv", command: "make report" }), "written"],
    ["written by a command that then failed", () => ({ file: "partial.md", command: "echo x > partial.md; false", fail: true }), "written"],
    ["written elsewhere and not listed", (dir, far) => ({ file: path.join(far, "unlisted"), command: "python3 create.py" }), null],
  ]) {
    test(`files: a file ${name} is ${flag ? `listed as ${flag}` : "not listed"}`, async () => {
      const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-ws-")))
      const far = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-far-")))
      await mkdir(path.join(folder, "out"))
      const { file, old, missing, ...spec } = run(folder, far)
      const target = path.resolve(folder, file)
      if (old) {
        await writeFile(target, "old\n")
        await utimes(target, new Date(2020, 0, 1), new Date(2020, 0, 1))
      }
      const c = await open(server)
      try {
        await c.until((m) => m.type === "changes")
        send(c, { type: "set_cwd", path: folder })
        await c.until((m) => m.type === "cwd" && m.path === folder)
        send(c, { type: "start", connectorId: "fake" })
        await c.until((m) => m.type === "session")
        c.messages.length = 0
        c.prompt(`shell-run ${JSON.stringify({ ...spec, ...(old || missing ? {} : { write: file }) })}`)
        await c.until((m) => m.type === "turn_end")
        const find = () => c.messages.flatMap((m) => (m.type === "files" ? m.files : [])).find((f) => f.path === target)
        for (let i = 0; i < (flag ? 40 : 12) && !find(); i++) await new Promise((r) => setTimeout(r, 50))
        if (flag) assert.equal(find()?.[flag], true)
        else assert.equal(find(), undefined)
      } finally {
        c.socket.close()
        for (const dir of [folder, far]) await rm(dir, { recursive: true, force: true })
      }
    })
  }

  test("files: with interactive replies off, prompts carry the behaviour note; slash commands not", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    c.messages.length = 0
    c.prompt("files-note")
    await c.until((m) => m.type === "turn_end")
    assert.equal(textOf(c.messages), "behaviour")
    c.messages.length = 0
    c.prompt("/files-note")
    await c.until((m) => m.type === "turn_end")
    assert.equal(textOf(c.messages), "no notes")
    c.socket.close()
  })

  test("repos: a repository outside the project does not join, also when a shell command changes files in it", async () => {
    const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-plain-")))
    const far = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-shell-")))
    const quiet = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-read-")))
    for (const repo of [far, quiet]) execFileSync("git", ["-C", repo, "init", "--quiet", "--initial-branch=main"])
    const c = await open(server)
    await c.until((m) => m.type === "changes")
    send(c, { type: "set_cwd", path: folder })
    await c.until((m) => m.type === "cwd" && m.path === folder)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    c.messages.length = 0
    c.prompt(`shell-in ${far}`)
    await c.until((m) => m.type === "turn_end")
    c.messages.length = 0
    c.prompt(`shell-look ${quiet}`)
    await c.until((m) => m.type === "turn_end")
    c.messages.length = 0
    send(c, { type: "refresh_repos" })
    const after = await c.until((m) => m.type === "repos")
    assert.ok(!after.repos.some((r) => r.root === far))
    assert.ok(!after.repos.some((r) => r.root === quiet))
    c.socket.close()
    for (const dir of [folder, far, quiet]) await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  })

  test("a file edit that asks permission comes with its change as a diff against the file now", async () => {
    await writeFile(path.join(cwd, "propose.txt"), "one\ntwo\nthree\n")
    const c = await open(server)
    c.prompt("propose")
    const request = await c.until((m) => m.type === "permission_request")
    assert.equal(request.kind, "edit")
    const p = request.proposal
    assert.deepEqual([p.displayPath, p.isNew, p.added, p.removed, p.error, p.note], ["propose.txt", false, 1, 1, null, null])
    const lines = p.text.split("\n")
    for (const line of [" one", "-two", "+TWO", " three"]) assert.ok(lines.includes(line), line)
    send(c, { type: "permission_response", id: request.id, optionId: "allow_once" })
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /outcome: allow_once/)

    // Something that is no file edit has no proposal.
    c.messages.length = 0
    c.prompt("permission")
    const other = await c.until((m) => m.type === "permission_request")
    assert.equal(other.proposal, null)
    send(c, { type: "permission_response", id: other.id, optionId: "allow_once" })
    await c.until((m) => m.type === "turn_end")
    c.socket.close()
  })

  test("commit: the chosen files are committed and the changes and the branch are sent again", async () => {
    const repo = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-commit-")))
    const g = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim()
    g("init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "a.txt"), "1\n")
    g("add", ".")
    g("commit", "--quiet", "-m", "base")
    await writeFile(path.join(repo, "a.txt"), "2\n")
    await writeFile(path.join(repo, "b.txt"), "b\n")
    g("config", "user.name", "t")
    g("config", "user.email", "t@t")
    const c = await open(server)
    send(c, { type: "set_cwd", path: repo })
    const before = await c.until((m) => m.type === "changes" && m.files?.length === 2)
    assert.deepEqual(before.files.map((f) => f.path), ["a.txt", "b.txt"])

    c.messages.length = 0
    send(c, { type: "commit", files: ["a.txt"], message: "Change a" })
    const result = await c.until((m) => m.type === "commit_result")
    assert.equal(result.subject, "Change a")
    assert.equal(result.hash, g("rev-parse", "--short", "HEAD"))
    const after = await c.until((m) => m.type === "changes" && m.files?.length === 1)
    assert.deepEqual(after.files.map((f) => f.path), ["b.txt"])

    // A refusal is an answer, not an "error" message.
    c.messages.length = 0
    send(c, { type: "commit", files: ["b.txt"], message: "  " })
    assert.match((await c.until((m) => m.type === "commit_result")).error, /Write a commit message/)
    send(c, { type: "commit", files: "b.txt", message: "x" })
    await c.until((m) => m.type === "error" && /Expected/.test(m.message))
    c.socket.close()
    await rm(repo, { recursive: true, force: true })
  })

  test("the History tab: log, files of a commit and their diff; refusals are answers", async () => {
    const repo = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-socket-log-")))
    const g = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim()
    g("init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "a.txt"), "1\n")
    g("add", ".")
    g("commit", "--quiet", "-m", "base")
    const hash = g("rev-parse", "HEAD")
    const c = await open(server)
    send(c, { type: "set_cwd", path: repo })
    await c.until((m) => m.type === "git" && m.branch === "main")
    send(c, { type: "get_log" })
    const log = await c.until((m) => m.type === "log")
    assert.deepEqual(log.commits.map((m) => m.subject), ["base"])
    send(c, { type: "get_commit", hash })
    assert.deepEqual((await c.until((m) => m.type === "commit_files")).files.map((f) => f.path), ["a.txt"])
    send(c, { type: "get_commit_diff", hash, path: "a.txt" })
    assert.match((await c.until((m) => m.type === "commit_diff")).text, /\+1/)
    send(c, { type: "get_commit", hash: "nope" })
    assert.match((await c.until((m) => m.type === "commit_files" && m.error)).error, /Not a commit/)

    // Stash: an answer, then the new stash list and the (now clean) changes.
    await writeFile(path.join(repo, "a.txt"), "2\n")
    send(c, { type: "stash", files: ["a.txt"], message: "wip" })
    assert.equal((await c.until((m) => m.type === "stash_result")).message, "Stashed.")
    const listed = await c.until((m) => m.type === "stashes" && m.stashes.length === 1)
    assert.equal(listed.stashes[0].message, "wip")
    c.messages.length = 0
    send(c, { type: "stash_action", action: "drop", index: 0, hash: "0".repeat(40) })
    assert.match((await c.until((m) => m.type === "stash_result")).error, /list has changed/)
    send(c, { type: "stash_action", action: "drop", index: 0, hash: listed.stashes[0].hash })
    assert.equal((await c.until((m) => m.type === "stash_result" && !m.error)).message, "Dropped.")
    send(c, { type: "get_stashes" })
    assert.deepEqual((await c.until((m) => m.type === "stashes" && m.stashes.length === 0)).stashes, [])
    send(c, { type: "stash", files: "a.txt", message: "" })
    await c.until((m) => m.type === "error" && /Expected/.test(m.message))
    c.socket.close()
    await rm(repo, { recursive: true, force: true })
  })

  test("with set_choices on, every prompt tells the agent about choices blocks; off again, none", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    send(c, { type: "set_choices", enabled: true })
    for (const text of ["one", "two"]) {
      c.messages.length = 0
      c.prompt(text)
      await c.until((m) => m.type === "turn_end")
      const reply = textOf(c.messages)
      assert.ok(reply.startsWith("echo: <tango-context>The user reads this conversation in Tango"), reply)
      assert.ok(reply.includes("```choices\n{"), reply)
      for (const block of ["input", "replies", "title"]) assert.ok(reply.includes("```" + block + "\n"), block)
      assert.ok(new RegExp(`</tango-context>\\s*${text} \\(`).test(reply), reply)
    }
    send(c, { type: "set_choices", enabled: false })
    c.messages.length = 0
    c.prompt("three")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /^echo: three \(/)
    c.socket.close()
  })

  describe("title blocks", () => {
    const withTitle = (title) => `reply: Done.\n\n\`\`\`title\n${title}\n\`\`\``
    const titleOf = (c, sessionId) => (m) =>
      m.type === "sessions" && m.sessions.find((s) => s.id === sessionId)?.title

    test("a ```title block of a reply names the session", async () => {
      const c = await open(server)
      c.prompt(withTitle('"Fix the cache"'), "v3")
      await c.until((m) => m.type === "turn_end")
      const { sessionId } = c.lastSession
      await c.until((m) => titleOf(c, sessionId)(m) === "Fix the cache")
      // The block is part of the reply the UI gets (it hides it).
      assert.match(textOf(c.messages), /```title\n"Fix the cache"\n```/)
      c.socket.close()
    })

    test("a title the user gave is not replaced", async () => {
      const c = await open(server)
      c.prompt("first", "v3")
      await c.until((m) => m.type === "turn_end")
      const { sessionId } = c.lastSession
      c.socket.send(JSON.stringify({ type: "rename_session", connectorId: "v3", sessionId, title: "My name" }))
      await c.until((m) => titleOf(c, sessionId)(m) === "My name")
      c.messages.length = 0
      c.prompt(withTitle("From the agent"), "v3")
      await c.until((m) => m.type === "turn_end")
      const list = await c.until((m) => m.type === "sessions")
      assert.equal(list.sessions.find((s) => s.id === sessionId).title, "My name")
      c.socket.close()
    })

    test("the agent's own title does not replace one it gave in a block, a later block does", async () => {
      const c = await open(server)
      c.prompt(withTitle("Block title"), "v3")
      await c.until((m) => m.type === "turn_end")
      const { sessionId } = c.lastSession
      await c.until((m) => titleOf(c, sessionId)(m) === "Block title")
      // The fake agent now sends its own title (the prompt) with this reply.
      c.messages.length = 0
      c.prompt("agent titled", "v3")
      await c.until((m) => m.type === "turn_end")
      await new Promise((r) => setTimeout(r, 100))
      const lists = c.messages.filter((m) => m.type === "sessions")
      assert.ok(lists.every((m) => m.sessions.find((s) => s.id === sessionId).title === "Block title"))
      c.prompt(withTitle("Second topic"), "v3")
      await c.until((m) => titleOf(c, sessionId)(m) === "Second topic")
      c.socket.close()
    })
  })

  test("a commit from the panel is told to the agent of that session with its next message only", async () => {
    const repo = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-told-")))
    const g = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim()
    g("init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "a.txt"), "1\n")
    g("add", ".")
    g("commit", "--quiet", "-m", "base")
    g("config", "user.name", "t")
    g("config", "user.email", "t@t")
    const c = await open(server)
    send(c, { type: "set_cwd", path: repo })
    await c.until((m) => m.type === "cwd")
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")

    await writeFile(path.join(repo, "a.txt"), "2\n")
    send(c, { type: "commit", files: ["a.txt"], message: "Change <a> to 2" })
    const { hash } = await c.until((m) => m.type === "commit_result")
    await writeFile(path.join(repo, "b.txt"), "b\n")
    send(c, { type: "commit", files: ["b.txt"], message: "Add b" })
    const second = await c.until((m) => m.type === "commit_result" && m.hash !== hash)

    c.messages.length = 0
    c.prompt("next")
    await c.until((m) => m.type === "turn_end")
    const reply = textOf(c.messages)
    assert.ok(reply.startsWith("echo: <tango-context>Since your last message the user committed with git"), reply)
    assert.ok(reply.includes(`- ${hash} "Change ‹a> to 2" (a.txt)`), reply) // "<" cannot close the note
    assert.ok(reply.includes(`- ${second.hash} "Add b" (b.txt)`), reply)
    assert.ok(/<\/tango-context>\s*next \(session/.test(reply), reply)

    c.messages.length = 0
    c.prompt("again")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /^echo: again \(/) // told once

    // A new conversation was not there and is not told.
    await writeFile(path.join(repo, "c.txt"), "c\n")
    send(c, { type: "commit", files: ["c.txt"], message: "Add c" })
    await c.until((m) => m.type === "commit_result" && m.hash && m.subject === "Add c")
    c.messages.length = 0
    send(c, { type: "new_session", connectorId: "fake" })
    await c.until((m) => m.type === "session") // (the fake agent numbers its sessions from 1 again)
    c.messages.length = 0
    c.prompt("fresh")
    await c.until((m) => m.type === "turn_end")
    assert.match(textOf(c.messages), /^echo: fresh \(/)
    c.socket.close()
    await rm(repo, { recursive: true, force: true })
  })

  test("set_option before any session is an error", async () => {
    const c = await open(server)
    send(c, { type: "set_option", optionId: "mode", value: "fast" })
    await c.until((m) => m.type === "error" && /pick a connector first/.test(m.message))
    c.socket.close()
  })

  test("a connector without agents or models reports no options", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "plain" })
    const session = await c.until((m) => m.type === "session")
    assert.deepEqual(session.options, [])
    c.socket.close()
  })

  test("set_cwd starts the new session with the same connector, agent and model", async () => {
    const c = await open(server)
    send(c, { type: "start", connectorId: "fake" })
    await c.until((m) => m.type === "session")
    setOption(c, "agent", "fast") // also switches the model to "small"
    await c.until((m) => m.type === "session" && cur(m, "agent") === "fast")
    c.messages.length = 0 // the first "session" message also had model "big"
    setOption(c, "model", "big")
    await c.until((m) => m.type === "session" && cur(m, "model") === "big")
    setOption(c, "effort", "high")
    await c.until((m) => m.type === "session" && cur(m, "effort") === "high")
    c.messages.length = 0
    send(c, { type: "set_cwd", path: path.join(cwd, "b") })
    await c.until((m) => m.type === "cwd")
    const session = await c.until(
      (m) =>
        m.type === "session" &&
        cur(m, "agent") === "fast" &&
        cur(m, "model") === "big" &&
        cur(m, "effort") === "high"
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
