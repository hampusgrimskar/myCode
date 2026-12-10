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
  /** Text output (shell output, file contents, error message). */
  output: string
  /** Exit code of a shell command, when the agent reports one. */
  exitCode: number | null
  /** File changes proposed or made by the tool. */
  diffs: Array<{ path: string; oldText: string | null; newText: string }>
  /** Output or diffs were longer than MAX_OUTPUT_CHARS and were cut. */
  truncated: boolean
}

// Kiro's `rawOutput`: { items: [{ Text: "..." } | { Json: { exit_status, stdout, stderr } }] }.
interface KiroRawOutput {
  items?: Array<{ Text?: string; Json?: { exit_status?: string; stdout?: string; stderr?: string } }>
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
      diffs.push({
        path: block.path,
        oldText: block.oldText == null ? null : cap(block.oldText, budget),
        newText: cap(block.newText, budget),
      })
    }
  }

  // Kiro's raw output: the only output for reads/edits, and the exit status for shell commands.
  let exitCode: number | null = null
  for (const item of raw?.items ?? []) {
    const status = item.Json?.exit_status?.match(/exit status: (-?\d+)/)
    if (status) exitCode = Number(status[1])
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
    output: cap(texts.join(""), budget),
    exitCode,
    diffs,
    truncated: budget.cut,
  }
}
