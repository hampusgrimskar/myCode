import assert from "node:assert/strict"
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import { after, before, describe, test } from "node:test"

import { compactTranscript, MAX_OUTPUT_CHARS, TranscriptStore, userTurns } from "../dist/transcript-store.js"

const call = (id, status, output = "") => ({ type: "tool_call", id, title: id, status, output, diffs: [] })

describe("compactTranscript", () => {
  test("joins text chunks, keeps each tool call once in its last state, drops other messages", () => {
    const log = [
      { type: "user_text", text: "hel" },
      { type: "user_text", text: "lo" },
      { type: "agent_text", text: "Sure" },
      { type: "agent_text", text: ", one moment." },
      call("t1", "pending"),
      { type: "permission_request", id: "p1" },
      { type: "agent_thought", text: "thinking" },
      call("t1", "completed", "done"),
      { type: "agent_text", text: "Done." },
      { type: "error", message: "boom" },
      { type: "turn_end", stopReason: "end_turn" },
      { type: "fork_point", point: 0 },
    ]
    assert.deepEqual(compactTranscript(log), [
      { type: "user_text", text: "hello" },
      { type: "agent_text", text: "Sure, one moment." },
      call("t1", "completed", "done"),
      { type: "agent_thought", text: "thinking" },
      { type: "agent_text", text: "Done." },
      { type: "turn_end", stopReason: "end_turn" },
      { type: "fork_point", point: 0 },
    ])
  })

  test("does not join a subagent's text with the session's, nor messages with images", () => {
    const log = [
      { type: "agent_text", text: "a" },
      { type: "agent_text", text: "b", subagent: "s1" },
      { type: "user_text", text: "look", images: [{ mimeType: "image/png", data: "x" }] },
      { type: "user_text", text: " here" },
    ]
    assert.equal(compactTranscript(log).length, 4)
  })

  test("cuts long tool output and marks it truncated", () => {
    const [kept] = compactTranscript([call("t1", "completed", "x".repeat(MAX_OUTPUT_CHARS + 10))])
    assert.equal(kept.output.length, MAX_OUTPUT_CHARS)
    assert.equal(kept.truncated, true)
  })
})

describe("userTurns", () => {
  test("counts user messages of the session, not chunks or subagents", () => {
    const messages = [
      { type: "user_text", text: "a" },
      { type: "user_text", text: "b" },
      { type: "user_image", image: {} },
      { type: "agent_text", text: "reply" },
      { type: "user_text", text: "task", subagent: "s1" },
      { type: "queued_sent", text: "c" },
      { type: "queued_sent", text: "d" },
      { type: "agent_text", text: "reply" },
      { type: "user_text", text: "e" },
    ]
    assert.equal(userTurns(messages), 4)
  })
})

describe("TranscriptStore", () => {
  let dir
  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "tango-transcripts-"))
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("writes gzip JSON, reads it back, removes it", async () => {
    const store = new TranscriptStore(dir)
    assert.equal(await store.read("kiro", "s/1"), null)
    await store.write("kiro", "s/1", [{ type: "user_text", text: "hi" }, { type: "agent_text", text: "hello" }])
    const files = await readdir(path.join(dir, "kiro"))
    assert.deepEqual(files, ["s%2F1.json.gz"])
    const raw = JSON.parse(gunzipSync(await readFile(path.join(dir, "kiro", files[0]))).toString())
    assert.equal(raw.version, 1)
    assert.deepEqual(await store.read("kiro", "s/1"), [
      { type: "user_text", text: "hi" },
      { type: "agent_text", text: "hello" },
    ])
    await store.remove("kiro", "s/1")
    assert.equal(await store.read("kiro", "s/1"), null)
  })

  test("writes in order: a read after several writes sees the last", async () => {
    const store = new TranscriptStore(dir)
    for (let i = 0; i < 5; i++) void store.write("kiro", "s2", [{ type: "agent_text", text: String(i) }])
    assert.deepEqual(await store.read("kiro", "s2"), [{ type: "agent_text", text: "4" }])
  })
})
