import type { RightPanel } from "@/components/right-bar"

/**
 * One tab of the right pane: Git, Files and Outline once each, a subagent each, a terminal each.
 * The chat is not one of them: it is pinned in front of them (components/tab-bar.tsx).
 */
export interface Tab {
  id: string
  kind: RightPanel
  /** A subagent tab: the subagent's id. */
  subagent?: string
}

/** The open tabs of a conversation, and the one shown in the pane (null: only the chat). */
export interface TabsState {
  conversation: number
  tabs: Tab[]
  active: string | null
}

export const panelTab = (kind: "git" | "files" | "outline"): Tab => ({ id: kind, kind })
export const subagentTab = (subagent: string): Tab => ({ id: `subagent:${subagent}`, kind: "subagent", subagent })
export const terminalTab = (n: number): Tab => ({ id: `terminal:${n}`, kind: "terminal" })

/** Opens a tab if it is not open yet, and shows it. */
export function openTab(state: TabsState, tab: Tab): TabsState {
  const tabs = state.tabs.some((t) => t.id === tab.id) ? state.tabs : [...state.tabs, tab]
  return { ...state, tabs, active: tab.id }
}

/** Shows an open tab, or only the chat (null). */
export function showTab(state: TabsState, id: string | null): TabsState {
  return { ...state, active: id }
}

/**
 * Closes a tab. If it was the one shown, the pane shows its neighbour ("neighbor": the next tab,
 * else the one before) or only the chat ("none").
 */
export function closeTab(state: TabsState, id: string, next: "neighbor" | "none"): TabsState {
  const index = state.tabs.findIndex((t) => t.id === id)
  if (index === -1) return state
  const tabs = state.tabs.filter((t) => t.id !== id)
  if (state.active !== id) return { ...state, tabs }
  const neighbour = next === "neighbor" ? (tabs[index] ?? tabs[index - 1] ?? null) : null
  return { ...state, tabs, active: neighbour?.id ?? null }
}
