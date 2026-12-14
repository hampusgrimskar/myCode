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
  /**
   * The agent's few words on what a shell command does ("List files in workspace root"), when it
   * gives them: Claude Code's Bash and Kiro's execute_bash both take a `description` input.
   */
  description: string | null
  /** The tool's name as a short label ("Bash", "Read", "Shell", "Read file"), when the agent says. */
  tool: string | null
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

// Claude Code also accepts `command_description` for `description`.
function shellDescription(
  input: { description?: unknown; command_description?: unknown } | null | undefined
): string | null {
  const text = typeof input?.description === "string" ? input.description : input?.command_description
  return typeof text === "string" && text.trim() ? text.trim() : null
}

// Kiro's shell tool: `run_command` (V3 `toolId`), `shell` or `execute_bash` (`toolName`).
const KIRO_SHELL_TOOLS = new Set(["run_command", "shell", "execute_bash"])
// Kiro V3 names no tool over ACP (only its own startup call has a `toolId`); its tool's kind does.
const KIND_LABELS: Record<string, string> = {
  execute: "Shell",
  read: "Read",
  edit: "Edit",
  delete: "Delete",
  move: "Move",
  search: "Search",
  fetch: "Fetch",
}

/**
 * The tool's name, as a short label. Claude Code's from `_meta.claudeCode.toolName` ("Bash",
 * "Read"; MCP tools as "MCP"). Kiro's from `_meta.kiro.toolId` or `toolName` ("Shell", or the id in
 * words: "read_file" is "Read file"), else from the tool's kind ("Read").
 */
function toolName(meta: unknown, kind: string | null | undefined): string | null {
  const m = meta as
    | { claudeCode?: { toolName?: unknown }; kiro?: { toolId?: unknown; toolName?: unknown } }
    | null
    | undefined
  const claude = m?.claudeCode?.toolName
  if (typeof claude === "string" && claude) return claude.startsWith("mcp__") ? "MCP" : claude
  if (!m?.kiro) return null
  const kiro = typeof m.kiro.toolId === "string" ? m.kiro.toolId : m.kiro.toolName
  if (typeof kiro !== "string" || !kiro) return (kind && KIND_LABELS[kind]) ?? null
  if (KIRO_SHELL_TOOLS.has(kiro)) return "Shell"
  const words = kiro.replace(/_/g, " ").trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The MCP server a tool call belongs to, or null for any other tool. Only Claude Code names it
 * (`_meta.claudeCode.toolName` is "mcp__<server>__<tool>"); Kiro's MCP tools are not recognised.
 */
export function mcpServerOf(meta: unknown): string | null {
  const name = (meta as { claudeCode?: { toolName?: unknown } } | null | undefined)?.claudeCode?.toolName
  if (typeof name !== "string" || !name.startsWith("mcp__")) return null
  return name.slice("mcp__".length).split("__")[0] || null
}

const stripFileUrl = (path: string) => (path.startsWith("file://") ? path.slice(7) : path)

// Kiro V3 wraps file contents: <file name="…" language="…" >\n<content>\n…\n</content>\n</file>
function unwrapFile(text: string) {
  const match = text.match(/^<file name="[^"]*"[^>]*>\n<content>\n([\s\S]*?)\n?<\/content>\n<\/file>$/)
  return match ? match[1] : text
}

// Claude Code sends a command's output as Markdown in a code fence ("```console\n…\n```") when the
// client has no terminal for it, as in a replayed session. The fence is as long as needed to hold
// the text, so the closing one matches the opening one.
function unwrapFence(text: string) {
  const match = text.match(/^(`{3,})[^`\n]*\n([\s\S]*?)\n?\1\s*$/)
  return match ? match[2] : text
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
  const input = call.rawInput as
    | { command?: unknown; description?: unknown; command_description?: unknown }
    | null
    | undefined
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
    description: call.kind === "execute" ? shellDescription(input) : null,
    tool: toolName(call._meta, call.kind),
    path: call.locations?.[0]?.path ? stripFileUrl(call.locations[0].path) : null,
    output: cap(unwrapFence(unwrapFile(texts.join(""))), budget),
    exitCode,
    diffs,
    truncated: budget.cut,
  }
}
