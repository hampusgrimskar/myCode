import type { ChatEntry, SeenChange, Subagent } from "@/lib/agent"

/** Which turn of the conversation changed a file, as far as MyCode saw it. */
export interface ChangeOrigin {
  /** 1 = the turn after the first prompt. */
  turn: number
  /** The tool calls that changed it in that turn ("Edit git.ts"); none when only polling saw it. */
  tools: string[]
  /** A tool call on it is still running. */
  live: boolean
}

export interface Origins {
  /** By absolute path. */
  byPath: Map<string, ChangeOrigin>
  /** The prompt of each turn (index 0 = turn 1), for tooltips. */
  prompts: string[]
}

const EDIT_KINDS = new Set(["edit", "delete", "move"])

/** An absolute path: paths of tool calls may be relative to the folder or file:// URLs. */
export function absolutePath(file: string, cwd: string | null) {
  const plain = file.startsWith("file://") ? file.slice(7) : file
  if (plain.startsWith("/") || !cwd) return plain
  return `${cwd.replace(/\/$/, "")}/${plain.replace(/^\.\//, "")}`
}

/**
 * The files the agent's tool calls changed, by the turn that changed them last. Subagents' tool
 * calls count for the turn their card appeared in. Failed tool calls changed nothing.
 */
export function changeOrigins(
  entries: ChatEntry[],
  subagents: Record<string, Subagent>,
  cwd: string | null
): Origins {
  const byPath = new Map<string, ChangeOrigin>()
  const prompts: string[] = []
  const visit = (list: ChatEntry[], turn: number) => {
    for (const entry of list) {
      if (entry.role === "subagent") {
        const sub = subagents[entry.id]
        if (sub) visit(sub.entries, turn)
        continue
      }
      if (entry.role !== "tool" || entry.call.status === "failed") continue
      const { call } = entry
      const files = [...call.diffs.map((d) => d.path), ...(EDIT_KINDS.has(call.kind ?? "") && call.path ? [call.path] : [])]
      for (const file of new Set(files.map((f) => absolutePath(f, cwd)))) {
        const known = byPath.get(file)
        const live = call.status === "pending" || call.status === "in_progress"
        if (known && known.turn === turn) {
          if (!known.tools.includes(call.title)) known.tools.push(call.title)
          known.live ||= live
        } else byPath.set(file, { turn, tools: [call.title], live })
      }
    }
  }
  let turn = 0
  let start = 0
  // Turn by turn: each user message starts one.
  for (let i = 0; i <= entries.length; i++) {
    const entry = entries[i]
    if (i === entries.length || entry.role === "user") {
      visit(entries.slice(start, i), turn)
      if (i === entries.length) break
      turn++
      prompts.push(entry.role === "user" ? entry.text : "")
      start = i + 1
    }
  }
  return { byPath, prompts }
}

/** The origin of a file: its tool calls, else when polling saw it change during a reply. */
export function originOf(origins: Origins, absolute: string, seen: SeenChange | undefined): ChangeOrigin | null {
  const fromTools = origins.byPath.get(absolute)
  if (fromTools && (!seen || fromTools.turn >= seen.turn)) return fromTools
  return seen ? { turn: seen.turn, tools: [], live: false } : null
}

/** "this turn" while it runs, "last turn", "3 turns ago". */
export function turnLabel(turn: number, turns: number, running: boolean) {
  const ago = turns - turn + (running ? 0 : 1)
  if (ago <= 0) return "this turn"
  if (ago === 1) return "last turn"
  return `${ago} turns ago`
}
