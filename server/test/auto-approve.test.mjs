import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { autoApproveOption, NO_AUTO_APPROVE, parseAutoApprove } from "../dist/auto-approve.js"
import { mcpServerOf } from "../dist/tool-calls.js"

const options = [
  { id: "once", kind: "allow_once" },
  { id: "always", kind: "allow_always" },
  { id: "no", kind: "reject_once" },
]
const ask = (kind, mcpServer = null, opts = options) => ({ kind, mcpServer, options: opts })

describe("autoApproveOption", () => {
  test("nothing is approved without rules", () => {
    assert.equal(autoApproveOption(NO_AUTO_APPROVE, "kiro", ask("read")), null)
  })

  test("a kind covers its ACP kinds; the answer is allow once, never allow always", () => {
    const rules = { kinds: ["read", "edit"], mcp: {} }
    for (const kind of ["read", "search", "edit", "delete", "move"]) {
      assert.equal(autoApproveOption(rules, "kiro", ask(kind)), "once", kind)
    }
    for (const kind of ["execute", "fetch", "other", "switch_mode"]) {
      assert.equal(autoApproveOption(rules, "kiro", ask(kind)), null, kind)
    }
  })

  test("a request of unknown kind, or without an allow-once option, is left to the user", () => {
    const rules = { kinds: ["read", "edit", "execute", "fetch", "other"], mcp: {} }
    assert.equal(autoApproveOption(rules, "kiro", ask(null)), null)
    assert.equal(autoApproveOption(rules, "kiro", ask("read", null, options.slice(1))), null)
  })

  test("switch_mode is never approved, whatever the rules", () => {
    const rules = { kinds: ["read", "edit", "execute", "fetch", "other"], mcp: {} }
    assert.equal(autoApproveOption(rules, "kiro", ask("switch_mode")), null)
  })

  test("an MCP tool follows the approved servers of its own agent only", () => {
    const rules = { kinds: ["other"], mcp: { claude: ["jira"] } }
    assert.equal(autoApproveOption(rules, "claude", ask("other", "jira")), "once")
    assert.equal(autoApproveOption(rules, "claude", ask("other", "docs")), null)
    assert.equal(autoApproveOption(rules, "kiro", ask("other", "jira")), null)
    // Not even `Object.prototype` names count as a connector.
    assert.equal(autoApproveOption(rules, "constructor", ask("other", "jira")), null)
  })
})

describe("parseAutoApprove", () => {
  test("keeps known kinds once and the servers as given", () => {
    assert.deepEqual(parseAutoApprove({ kinds: ["read", "read", "bogus", 3], mcp: { kiro: ["a", "", 4] } }), {
      kinds: ["read"],
      mcp: { kiro: ["a"] },
    })
  })

  test("refuses the wrong shape", () => {
    for (const value of [null, {}, { kinds: "read", mcp: {} }, { kinds: [], mcp: [] }, { kinds: [], mcp: { k: "x" } }]) {
      assert.equal(parseAutoApprove(value), null, JSON.stringify(value))
    }
  })
})

describe("mcpServerOf", () => {
  test("is the server of Claude Code's mcp__<server>__<tool>", () => {
    const meta = (toolName) => ({ claudeCode: { toolName } })
    assert.equal(mcpServerOf(meta("mcp__jira__create_issue")), "jira")
    assert.equal(mcpServerOf(meta("Bash")), null)
    assert.equal(mcpServerOf(meta("mcp__")), null)
    assert.equal(mcpServerOf({ kiro: { toolName: "shell" } }), null)
    assert.equal(mcpServerOf(undefined), null)
  })
})
