// summarizeToolCall with payloads recorded from kiro-cli 2.37.1 (shortened).
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { MAX_OUTPUT_CHARS, summarizeToolCall } from "../dist/tool-calls.js"

describe("summarizeToolCall", () => {
  test("a new tool call without status is pending", () => {
    const info = summarizeToolCall({
      toolCallId: "t1",
      title: "Running: ls -la",
      kind: "execute",
      rawInput: { command: "ls -la", working_dir: "/tmp/x" },
    })
    assert.deepEqual(info, {
      id: "t1",
      title: "Running: ls -la",
      kind: "execute",
      status: "pending",
      command: "ls -la",
      path: null,
      output: "",
      exitCode: null,
      diffs: [],
      truncated: false,
    })
  })

  test("shell output comes from content; the exit code from Kiro's rawOutput", () => {
    const info = summarizeToolCall({
      toolCallId: "t2",
      title: "Running: cat does-not-exist.txt",
      kind: "execute",
      status: "completed",
      rawInput: { command: "cat does-not-exist.txt" },
      content: [
        {
          type: "content",
          content: { type: "text", text: "cat: does-not-exist.txt: No such file or directory\n" },
        },
      ],
      rawOutput: {
        items: [
          {
            Json: {
              exit_status: "exit status: 1",
              stdout: "",
              stderr: "cat: does-not-exist.txt: No such file or directory\n",
            },
          },
        ],
      },
    })
    assert.equal(info.status, "completed")
    assert.equal(info.exitCode, 1)
    assert.equal(info.output, "cat: does-not-exist.txt: No such file or directory\n")
  })

  test("without content, the output comes from Kiro's rawOutput items", () => {
    const read = summarizeToolCall({
      toolCallId: "t3",
      title: "Reading notes.txt:1",
      kind: "read",
      status: "completed",
      rawInput: { operations: [{ mode: "Line", path: "/tmp/x/notes.txt" }] },
      rawOutput: { items: [{ Text: "line one\nline two" }] },
    })
    assert.equal(read.output, "line one\nline two")
    assert.equal(read.command, null) // only execute tools have a command
    assert.equal(read.exitCode, null)

    const shell = summarizeToolCall({
      toolCallId: "t4",
      kind: "execute",
      status: "completed",
      rawOutput: { items: [{ Json: { exit_status: "exit status: 0", stdout: "hi\n", stderr: "" } }] },
    })
    assert.equal(shell.output, "hi\n")
    assert.equal(shell.exitCode, 0)
    assert.equal(shell.title, "Tool call")
  })

  test("edits keep their diffs; Kiro's file-tool command is not a shell command", () => {
    const info = summarizeToolCall({
      toolCallId: "t5",
      title: "Editing notes.txt",
      kind: "edit",
      status: "completed",
      content: [{ type: "diff", path: "/tmp/x/notes.txt", oldText: "line two", newText: "line 2" }],
      rawInput: { command: "strReplace", path: "/tmp/x/notes.txt" },
      rawOutput: { items: [{ Text: "Successfully replaced 1 occurrence(s)." }] },
    })
    assert.deepEqual(info.diffs, [
      { path: "/tmp/x/notes.txt", oldText: "line two", newText: "line 2" },
    ])
    assert.equal(info.command, null)
    assert.equal(info.output, "Successfully replaced 1 occurrence(s).")
  })

  test("a denied tool call is failed with Kiro's message", () => {
    const info = summarizeToolCall({
      toolCallId: "t6",
      title: "shell",
      kind: "execute",
      status: "failed",
      content: [{ type: "content", content: { type: "text", text: "User denied tool execution" } }],
    })
    assert.equal(info.status, "failed")
    assert.equal(info.output, "User denied tool execution")
  })

  test("Kiro V3 shell: plain output and exit code from rawOutput; failed status", () => {
    const info = summarizeToolCall({
      toolCallId: "run_command_toolu_1",
      title: "Run requested cat on missing file",
      kind: "execute",
      status: "failed",
      content: [
        {
          type: "content",
          content: {
            type: "text",
            text: "Output:\ncat: does-not-exist.txt: No such file or directory\n\n\nExit Code: 1",
          },
        },
      ],
      rawInput: { command: "cat does-not-exist.txt", run_in_background: false },
      rawOutput: {
        output: "cat: does-not-exist.txt: No such file or directory\n",
        exitCode: 1,
        message: "Output:\n…",
      },
    })
    assert.deepEqual(
      [info.status, info.command, info.output, info.exitCode],
      ["failed", "cat does-not-exist.txt", "cat: does-not-exist.txt: No such file or directory\n", 1]
    )
  })

  test("Kiro V3 read: the <file> wrapper is removed and the path comes from locations", () => {
    const info = summarizeToolCall({
      toolCallId: "t1",
      title: "Read File",
      kind: "read",
      status: "completed",
      locations: [{ path: "/tmp/x/notes.txt" }],
      content: [
        {
          type: "content",
          content: {
            type: "text",
            text: '<file name="/tmp/x/notes.txt" language="plaintext" >\n<content>\nline one\nline two\n\n</content>\n</file>',
          },
        },
      ],
    })
    assert.equal(info.output, "line one\nline two\n")
    assert.equal(info.path, "/tmp/x/notes.txt")
  })

  test("Kiro V3 edit: empty placeholder diff skipped, file:// stripped, unchanged lines trimmed", () => {
    const placeholder = summarizeToolCall({
      toolCallId: "t2",
      kind: "edit",
      status: "pending",
      content: [{ type: "diff", path: "", oldText: "", newText: "" }],
    })
    assert.deepEqual(placeholder.diffs, [])

    const done = summarizeToolCall({
      toolCallId: "t2",
      title: "Replace in File",
      kind: "edit",
      status: "completed",
      content: [
        {
          type: "diff",
          path: "file:///tmp/x/notes.txt",
          oldText: "line one\nline two\nline three\n",
          newText: "line one\nline 2\nline three\n",
        },
      ],
      rawOutput: { message: "Replaced text in /tmp/x/notes.txt" },
    })
    assert.deepEqual(done.diffs, [{ path: "/tmp/x/notes.txt", oldText: "line two", newText: "line 2" }])
  })

  test("long output is cut and marked", () => {
    const text = "x".repeat(MAX_OUTPUT_CHARS + 100)
    const info = summarizeToolCall({
      toolCallId: "t7",
      content: [{ type: "content", content: { type: "text", text } }],
    })
    assert.equal(info.output.length, MAX_OUTPUT_CHARS)
    assert.equal(info.truncated, true)
  })
})
