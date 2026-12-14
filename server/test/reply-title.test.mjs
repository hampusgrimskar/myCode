import assert from "node:assert/strict"
import { describe, test } from "node:test"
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
