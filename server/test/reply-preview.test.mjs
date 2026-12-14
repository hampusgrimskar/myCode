import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { previewFromReply } from "../dist/reply-preview.js"

describe("previewFromReply", () => {
  test("is the first sentence, as plain text", () => {
    assert.equal(
      previewFromReply("Fixed the **scroll** in `App.tsx`. Then I ran the tests."),
      "Fixed the scroll in App.tsx."
    )
  })

  test("adds the next sentence when the first is very short", () => {
    assert.equal(previewFromReply("No. The cache is never cleared here."), "No. The cache is never cleared here.")
  })

  test("skips code, headings and lead-ins", () => {
    assert.equal(
      previewFromReply("## Result\n\nWhat changed:\n\n```ts\nconst a = 1\n```\n\n- Both causes are fixed."),
      "Both causes are fixed."
    )
  })

  test("ignores reply blocks such as ```choices", () => {
    assert.equal(previewFromReply('Pick one.\n\n```choices\n{"question": "x"}\n```'), "Pick one.")
  })

  test("is null without prose, and cut when long", () => {
    assert.equal(previewFromReply("```title\nOnly a title\n```"), null)
    assert.equal(previewFromReply(""), null)
    const long = previewFromReply("word ".repeat(100))
    assert.equal(long.length, 160)
    assert.ok(long.endsWith("…"))
  })
})
