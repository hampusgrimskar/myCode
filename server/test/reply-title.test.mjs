import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { behaviourNote, choicesNote } from "../dist/agent-socket.js"
import { titleFromReply } from "../dist/reply-title.js"

const block = (body, fence = "```") => `${fence}title\n${body}\n${fence}`

describe("titleFromReply", () => {
  test("is the line of a title block, without quotes", () => {
    assert.equal(titleFromReply(`Done.\n\n${block("Fix the cache")}`), "Fix the cache")
    assert.equal(titleFromReply(block('"Fix the cache"')), "Fix the cache")
    assert.equal(titleFromReply(block("Fix   the\tcache ", "~~~")), "Fix the cache")
  })

  test("the last block counts; only its first line", () => {
    assert.equal(titleFromReply(`${block("One")}\ntext\n${block("\nTwo\nignored")}`), "Two")
  })

  test("is cut at 80 characters", () => {
    assert.equal(titleFromReply(block("x".repeat(200))).length, 80)
  })

  test("no block, an empty block, an unfinished one or another kind of block is no title", () => {
    for (const reply of [
      "A reply about a title.",
      block("   "),
      "```title\nUnfinished",
      "```ts\nconst title = 1\n```",
      "text ```title\nIn a line\n```",
    ]) {
      assert.equal(titleFromReply(reply), null, reply)
    }
  })
})

describe("choicesNote", () => {
  test("behaviourNote asks for a description of shell commands", () => {
    assert.match(behaviourNote, /\n- Always fill in the `description` input of your shell tool/)
    assert.doesNotMatch(choicesNote(), /`description` input of your shell tool/)
  })

  test("behaviourNote tells the agent that mermaid and html blocks are drawn", () => {
    assert.match(behaviourNote, /\n- A ```mermaid or ```html block in your reply is drawn for the user\./)
    assert.doesNotMatch(choicesNote(), /mermaid/)
  })

  test("leaves the writing rules to behaviourNote", () => {
    assert.doesNotMatch(choicesNote(), /Write every reply following these rules/)
    assert.match(behaviourNote, /\nWrite every reply following these rules:\n- No trailing "-ing" phrases/)
    assert.match(behaviourNote, /\n- No em dashes, en dashes/)
    assert.ok(behaviourNote.endsWith("Spell out arrows and abbreviations.</my-code-context>\n\n"))
  })

  test("names the current title and says it may be updated", () => {
    const note = choicesNote('Fix "the" cache\nnow')
    assert.match(note, /The current title is "Fix 'the' cache now"; if it no longer fits, you may update it\./)
  })

  test("has no current title for a new or unnamed session, or one that is a hidden note", () => {
    for (const title of [undefined, null, "", "<my-code-context>The user reads…</my-code-context>"]) {
      assert.doesNotMatch(choicesNote(title), /current title/)
    }
  })
})
