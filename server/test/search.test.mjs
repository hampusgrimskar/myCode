// Tests run against the compiled output (dist/), so `npm test` builds first.
import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { messageOf, searchContent } from "../dist/search.js"
import { startServer } from "../dist/index.js"

const NOTE = "<tango-context>Hidden note about title and search.</tango-context>\n\n"

const session = (connectorId, sessionId, cwd, updatedAt) => ({
  connectorId,
  sessionId,
  cwd,
  createdIn: cwd,
  title: null,
  updatedAt,
})

describe("messageOf", () => {
  test("reads Kiro prompts and replies, and hides Tango's notes", () => {
    const prompt = JSON.stringify({ kind: "Prompt", data: { content: [{ kind: "text", data: NOTE + "hello kiro" }] } })
    assert.deepEqual(messageOf("kiro", prompt), { role: "user", text: "hello kiro" })
    const reply = JSON.stringify({
      kind: "AssistantMessage",
      data: { content: [{ kind: "text", data: "hi" }, { kind: "toolUse", data: {} }] },
    })
    assert.deepEqual(messageOf("kiro", reply), { role: "agent", text: "hi" })
    assert.equal(messageOf("kiro", JSON.stringify({ kind: "ToolResults", data: {} })), null)
  })

  test("reads Kiro V3 messages: the user's text and what the agent says, not its reasoning", () => {
    const line = (payload) => JSON.stringify({ id: "x", timestamp: "t", payload })
    assert.deepEqual(messageOf("kiro", line({ type: "user", content: NOTE + "question" })), { role: "user", text: "question" })
    // Sessions from before the rename to Tango have the old tag.
    const oldNote = "<my-code-context>An older note.</my-code-context>\n\n"
    assert.deepEqual(messageOf("kiro", line({ type: "user", content: oldNote + NOTE + "question" })), { role: "user", text: "question" })
    assert.deepEqual(messageOf("kiro", line({ type: "assistant", operationType: "Say", content: "answer" })), {
      role: "agent",
      text: "answer",
    })
    assert.equal(messageOf("kiro", line({ type: "assistant", operationType: "Reasoning", content: "hmm" })), null)
    assert.equal(messageOf("kiro", line({ type: "tool_result", content: "output" })), null)
  })

  test("reads Claude Code messages with a string or a list as content, but not subagent ones", () => {
    const user = JSON.stringify({ type: "user", message: { role: "user", content: "plain" } })
    assert.deepEqual(messageOf("claude", user), { role: "user", text: "plain" })
    const reply = JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "text", text: "answer" }, { type: "tool_use", name: "x" }] },
    })
    assert.deepEqual(messageOf("claude", reply), { role: "agent", text: "answer" })
    const side = JSON.stringify({ type: "user", isSidechain: true, message: { content: "inner" } })
    assert.equal(messageOf("claude", side), null)
    assert.equal(messageOf("claude", "not json"), null)
  })
})

describe("searchContent", () => {
  let dir
  let roots
  const sessions = [
    session("kiro", "k1", "/work/a", "2026-12-10T10:00:00Z"),
    session("claude", "c1", "/work/b", "2026-12-12T10:00:00Z"),
    session("claude", "c2", "/work/moved", "2026-12-11T10:00:00Z"),
    session("kiro", "v3sess", "/work/a", "2026-12-13T10:00:00Z"),
    session("kiro", "gone", "/work/a", "2026-12-09T10:00:00Z"),
  ]
  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "tango-search-"))
    roots = { kiro: path.join(dir, "kiro"), claude: path.join(dir, "claude") }
    await mkdir(path.join(roots.kiro, "cli"), { recursive: true })
    await mkdir(path.join(roots.kiro, "abc123", "v3sess"), { recursive: true })
    await mkdir(path.join(roots.claude, "-work-b"), { recursive: true })
    await mkdir(path.join(roots.claude, "-somewhere-else"), { recursive: true })
    const kiro = (kind, text) => JSON.stringify({ kind, data: { content: [{ kind: "text", data: text }] } })
    await writeFile(
      path.join(roots.kiro, "cli", "k1.jsonl"),
      [kiro("Prompt", NOTE + "How does the Billing report work?"), kiro("AssistantMessage", "The billing report sums usage.")].join("\n") + "\n"
    )
    const claude = (type, content) => JSON.stringify({ type, message: { content } })
    await writeFile(
      path.join(roots.claude, "-work-b", "c1.jsonl"),
      [claude("user", "Fix the \"quoted\" thing"), claude("assistant", [{ type: "text", text: "Done." }])].join("\n") + "\n"
    )
    const v3 = (type, operationType, content) => JSON.stringify({ id: "i", payload: { type, operationType, content } })
    await writeFile(
      path.join(roots.kiro, "abc123", "v3sess", "messages.jsonl"),
      [v3("user", undefined, NOTE + "newest billing question"), v3("assistant", "Say", "Billing answer")].join("\n") + "\n"
    )
    // Found by looking in every folder: the session's folder is not where it was created.
    await writeFile(
      path.join(roots.claude, "-somewhere-else", "c2.jsonl"),
      claude("user", "billing in claude") + "\n"
    )
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("finds a text case-insensitively, newest session first, once per session", async () => {
    const hits = await searchContent(sessions, "BILLING", roots)
    assert.deepEqual(
      hits.map((h) => [h.sessionId, h.role, h.matches]),
      [
        ["v3sess", "user", 2],
        ["c2", "user", 1],
        ["k1", "user", 2],
      ]
    )
    assert.match(hits[2].snippet, /Billing report work/)
  })

  test("does not match the notes put before prompts", async () => {
    assert.deepEqual(await searchContent(sessions, "hidden note", roots), [])
  })

  test("finds text with quotes in it", async () => {
    const hits = await searchContent(sessions, 'the "quoted"', roots)
    assert.deepEqual(hits.map((h) => h.sessionId), ["c1"])
  })

  test("ignores a text that is too short, and sessions without a history file", async () => {
    assert.deepEqual(await searchContent(sessions, "b", roots), [])
    assert.deepEqual(await searchContent(sessions, "zzzz-nothing", roots), [])
  })
})

describe("/api/search", () => {
  let dir
  let server
  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "tango-search-api-"))
    await mkdir(path.join(dir, "kiro", "cli"), { recursive: true })
    await writeFile(
      path.join(dir, "kiro", "cli", "s1.jsonl"),
      JSON.stringify({ kind: "Prompt", data: { content: [{ kind: "text", data: "find the needle here" }] } }) + "\n"
    )
    const sessionsFile = path.join(dir, "sessions.json")
    await writeFile(
      sessionsFile,
      JSON.stringify({ sessions: [session("kiro", "s1", "/work/a", "2026-12-10T10:00:00Z")] })
    )
    server = await startServer({
      port: 0,
      token: "t",
      sessionsFile,
      settingsFile: path.join(dir, "settings.json"),
      historyRoots: { kiro: path.join(dir, "kiro"), claude: path.join(dir, "claude") },
    })
  })
  after(async () => {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  })

  test("needs the token and answers with the hits", async () => {
    assert.equal((await fetch(`${server.url}/api/search?q=needle`)).status, 401)
    const res = await fetch(`${server.url}/api/search?q=needle`, { headers: { Authorization: "Bearer t" } })
    assert.equal(res.status, 200)
    const { hits } = await res.json()
    assert.equal(hits.length, 1)
    assert.equal(hits[0].sessionId, "s1")
    assert.match(hits[0].snippet, /needle/)
  })
})
