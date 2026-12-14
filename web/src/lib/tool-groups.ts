import type { ChatEntry, ToolCallInfo } from "@/lib/agent"

export type ToolEntry = Extract<ChatEntry, { role: "tool" }>
/** What a group holds: tool calls, and the thoughts between them. */
export type GroupEntry = ToolEntry | Extract<ChatEntry, { role: "thought" }>

/** What a conversation shows: one entry, or a run of tool calls as one collapsed row. */
export type ShownItem = { type: "entry"; index: number } | { type: "tools"; indices: number[] }

/** Waits for the user's permission answer: shown on its own, never hidden in a group. */
function asksNow(entry: ChatEntry) {
  return entry.role === "tool" && entry.permission !== null && entry.permission.answer === null
}

/**
 * Groups two or more tool calls in a row into one item, with the thoughts between them (the model
 * deciding on its next step); everything else stays an entry of its own. A thought before the
 * first call or after the last (the reasoning behind the reply) stays outside, so a thought that
 * is still being written after a call joins the group only when the next call comes. Indices are
 * those of `entries`.
 */
export function groupToolCalls(entries: ChatEntry[]): ShownItem[] {
  const items: ShownItem[] = []
  let run: number[] = []
  let calls = 0
  // Thoughts after the run's last call: in it only if another call follows.
  let thoughts: number[] = []
  const flush = () => {
    if (calls >= 2) items.push({ type: "tools", indices: run })
    else for (const index of run) items.push({ type: "entry", index })
    for (const index of thoughts) items.push({ type: "entry", index })
    run = []
    calls = 0
    thoughts = []
  }
  entries.forEach((entry, index) => {
    if (entry.role === "tool" && !asksNow(entry)) {
      run.push(...thoughts, index)
      thoughts = []
      calls++
      return
    }
    if (entry.role === "thought" && calls > 0) {
      thoughts.push(index)
      return
    }
    flush()
    items.push({ type: "entry", index })
  })
  flush()
  return items
}

/** Finished with an error: failed, or a command with a non-zero exit code (tool-call-entry.tsx). */
export function callFailed(call: ToolCallInfo) {
  const finished = call.status === "completed" || call.status === "failed"
  return call.status === "failed" || (finished && call.exitCode !== null && call.exitCode !== 0)
}

export function callRunning(call: ToolCallInfo) {
  return call.status === "pending" || call.status === "in_progress"
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * What a group of tool calls did, by kind, in the order the kinds first appear: "Read 2 files,
 * ran 3 commands".
 */
export function summarizeCalls(calls: ToolCallInfo[]) {
  const phrase = (kind: string | null, n: number) => {
    switch (kind) {
      case "read":
        return `read ${plural(n, "file", "files")}`
      case "edit":
      case "delete":
      case "move":
        return `changed ${plural(n, "file", "files")}`
      case "execute":
        return `ran ${plural(n, "command", "commands")}`
      case "search":
        return plural(n, "search", "searches")
      case "fetch":
        return `fetched ${plural(n, "page", "pages")}`
      default:
        return `used ${plural(n, "tool", "tools")}`
    }
  }
  // Kinds that read the same are counted together (edit, delete, move).
  const counts = new Map<string, { kind: string | null; n: number }>()
  for (const call of calls) {
    const key = phrase(call.kind, 1)
    const count = counts.get(key)
    if (count) count.n++
    else counts.set(key, { kind: call.kind, n: 1 })
  }
  const text = [...counts.values()].map(({ kind, n }) => phrase(kind, n)).join(", ")
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** A call's line in a few words: the agent's description of a command, else its title. */
export function callLabel(call: ToolCallInfo) {
  return (call.command !== null && call.description) || call.title
}
