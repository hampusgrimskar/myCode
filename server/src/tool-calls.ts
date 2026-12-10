import type * as acp from "@agentclientprotocol/sdk"

/** Most output kept per tool call; the rest is cut off (the UI says so). */
export const MAX_OUTPUT_CHARS = 20_000

/** A tool call as the UI shows it. Sent whole on every change. */
export interface ToolCallInfo {
  id: string
  title: string
  /** ACP tool kind: "read", "edit", "execute", "search", "fetch", ... */
  kind: string | null
  status: "pending" | "in_progress" | "completed" | "failed"
  /** The shell command, for `execute` tools. */
  command: string | null
  /** The first file the tool works on, if the agent says. */
  path: string | null
  /** Text output (shell output, file contents, error message). */
  output: string
  /** Exit code of a shell command, when the agent reports one. */
  exitCode: number | null
  /** File changes proposed or made by the tool. */
  diffs: Array<{ path: string; oldText: string | null; newText: string }>
  /** Output or diffs were longer than MAX_OUTPUT_CHARS and were cut. */
  truncated: boolean
}

// Kiro's `rawOutput`.
// V2: { items: [{ Text: "..." } | { Json: { exit_status: "exit status: 1", stdout, stderr } }] }.
// V3: shell { output, exitCode, message }, others { message }.
interface KiroRawOutput {
  items?: Array<{ Text?: string; Json?: { exit_status?: string; stdout?: string; stderr?: string } }>
  output?: unknown
  exitCode?: unknown
}

const stripFileUrl = (path: string) => (path.startsWith("file://") ? path.slice(7) : path)

// Kiro V3 wraps file contents: <file name="…" language="…" >\n<content>\n…\n</content>\n</file>
function unwrapFile(text: string) {
  const match = text.match(/^<file name="[^"]*"[^>]*>\n<content>\n([\s\S]*?)\n?<\/content>\n<\/file>$/)
  return match ? match[1] : text
}

/**
 * Keeps only the changed lines of a diff. Kiro V3 sends the whole file before and after an edit;
 * the lines both share at the start and the end are dropped.
 */
function trimDiff(oldText: string, newText: string) {
  const a = oldText.split("\n")
  const b = newText.split("\n")
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return {
    oldText: a.slice(start, a.length - end).join("\n"),
    newText: b.slice(start, b.length - end).join("\n"),
  }
}

function cap(text: string, budget: { left: number; cut: boolean }) {
  if (text.length <= budget.left) {
    budget.left -= text.length
    return text
  }
  budget.cut = true
  const kept = text.slice(0, Math.max(0, budget.left))
  budget.left = 0
  return kept
}

/** Turns the merged ACP tool call state into what the UI needs. */
export function summarizeToolCall(call: acp.ToolCallUpdate): ToolCallInfo {
  const budget = { left: MAX_OUTPUT_CHARS, cut: false }
  const input = call.rawInput as { command?: unknown } | null | undefined
  const raw = (call.rawOutput ?? null) as KiroRawOutput | null

  // Standard ACP content first; Kiro also streams shell output there.
  const texts: string[] = []
  const diffs: ToolCallInfo["diffs"] = []
  for (const block of call.content ?? []) {
    if (block.type === "content" && block.content.type === "text") texts.push(block.content.text)
    if (block.type === "diff") {
      // Kiro V3 first sends an empty placeholder diff.
      if (!block.path && !block.oldText && !block.newText) continue
      const changed =
        block.oldText == null ? { oldText: null, newText: block.newText } : trimDiff(block.oldText, block.newText)
      diffs.push({
        path: stripFileUrl(block.path),
        oldText: changed.oldText == null ? null : cap(changed.oldText, budget),
        newText: cap(changed.newText, budget),
      })
    }
  }

  // Kiro's raw output: the only output for reads/edits, and the exit status for shell commands.
  let exitCode: number | null = typeof raw?.exitCode === "number" ? raw.exitCode : null
  for (const item of raw?.items ?? []) {
    const status = item.Json?.exit_status?.match(/exit status: (-?\d+)/)
    if (status) exitCode = Number(status[1])
  }
  // Kiro V3 shell: the plain output (its `content` adds "Output:" and "Exit Code: N" around it).
  if (typeof raw?.output === "string") {
    texts.length = 0
    texts.push(raw.output)
  }
  if (texts.length === 0 && raw?.items) {
    for (const item of raw.items) {
      if (typeof item.Text === "string") texts.push(item.Text)
      if (item.Json) texts.push((item.Json.stdout ?? "") + (item.Json.stderr ?? ""))
    }
  }

  return {
    id: call.toolCallId,
    title: call.title ?? "Tool call",
    kind: call.kind ?? null,
    status: call.status ?? "pending",
    command: call.kind === "execute" && typeof input?.command === "string" ? input.command : null,
    path: call.locations?.[0]?.path ? stripFileUrl(call.locations[0].path) : null,
    output: cap(unwrapFile(texts.join("")), budget),
    exitCode,
    diffs,
    truncated: budget.cut,
  }
}
