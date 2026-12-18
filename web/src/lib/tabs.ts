import type { RightPanel } from "@/components/right-bar"

/** The id of the chat's tab: always open, in one of the panes, and never closed. */
export const CHAT = "chat"

/** What a tab shows: a subagent's work, a terminal, a file's diff or a file's text. */
export type TabKind = RightPanel | "diff" | "file"

/**
 * A diff tab's file: a changed file of a repository (against its last commit), or a file of a
 * commit or stash (against its parent).
 */
export type DiffSource = { kind: "working"; repo: string; path: string } | { kind: "commit"; hash: string; path: string }

/** One tab other than the chat: a subagent each, a terminal each, a diff or a file each. */
export interface Tab {
  id: string
  kind: TabKind
  /** A subagent tab: the subagent's id. */
  subagent?: string
  /** A terminal tab: the folder its shell started in. */
  cwd?: string
  /** A diff tab: whose diff. */
  diff?: DiffSource
  /** A file tab: the file (absolute). */
  path?: string
}

/** A pane: its tabs (ids, the chat's too) in the order of its bar, and the one it shows. */
export interface Pane {
  tabs: string[]
  active: string
}

/**
 * How the panes share the space: a pane, or a split of its space into parts side by side ("row":
 * left to right) or one above the other ("column": top to bottom), each a pane or a split again.
 * `sizes` are the parts' shares of the split's space (they add up to 1). Panes and splits have
 * ids from one counter.
 */
export type Layout =
  | { type: "pane"; id: number }
  | { type: "split"; id: number; dir: "row" | "column"; children: Layout[]; sizes: number[] }

/**
 * The open tabs of a session and where they are. Every open tab and the chat are in exactly
 * one pane, and every pane is in the layout once. New tabs open in the focused pane.
 */
export interface TabsState {
  tabs: Tab[]
  panes: Record<number, Pane>
  layout: Layout
  focus: number
  /** The next free id for a pane or split. */
  next: number
  /**
   * The preview tab, if any: a diff or file opened with one click, shown in italics and replaced
   * by the next one opened that way; it stays once kept (a double click). As in VS Code.
   */
  preview?: string | null
}

/** Where a tab dropped on a pane opens a new pane next to it. */
export type Side = "left" | "right" | "top" | "bottom"

export const panelTab = (kind: "git" | "files" | "outline"): Tab => ({ id: kind, kind })
export const subagentTab = (subagent: string): Tab => ({ id: `subagent:${subagent}`, kind: "subagent", subagent })
export const terminalTab = (n: number, cwd: string): Tab => ({ id: `terminal:${n}`, kind: "terminal", cwd })
export const diffTab = (diff: DiffSource): Tab => ({
  id: diff.kind === "working" ? `diff:${diff.repo}:${diff.path}` : `diff@${diff.hash}:${diff.path}`,
  kind: "diff",
  diff,
})
export const fileTab = (path: string): Tab => ({ id: `file:${path}`, kind: "file", path })

/**
 * Opens a diff or file as the preview tab (see TabsState.preview) and shows it: an open tab is
 * only shown (a kept one stays kept); else the preview tab of the focused pane is replaced in its
 * place, or the tab opens at the end of the focused pane.
 */
export function previewTab(state: TabsState, tab: Tab): TabsState {
  if (paneOf(state, tab.id) !== -1) return showTab(state, tab.id)
  const old = state.preview ?? null
  const pane = old === null ? -1 : paneOf(state, old)
  if (old !== null && pane === (state.panes[state.focus] ? state.focus : pane)) {
    const panes = { ...state.panes, [pane]: { tabs: state.panes[pane].tabs.map((id) => (id === old ? tab.id : id)), active: tab.id } }
    return { ...state, tabs: [...state.tabs.filter((t) => t.id !== old), tab], panes, focus: pane, preview: tab.id }
  }
  return { ...openTab(state, tab), preview: tab.id }
}

/** Keeps the preview tab: the next preview opens a tab of its own. */
export function keepTab(state: TabsState, id: string): TabsState {
  return state.preview === id ? { ...state, preview: null } : state
}

/** Opens a diff or file as a tab of its own (not the preview one), or keeps it if it is that. */
export function openKeptTab(state: TabsState, tab: Tab): TabsState {
  return keepTab(paneOf(state, tab.id) === -1 ? openTab(state, tab) : showTab(state, tab.id), tab.id)
}

/** The ids of the panes in a layout, in reading order (the first one is at the top left). */
export function paneIds(layout: Layout): number[] {
  return layout.type === "pane" ? [layout.id] : layout.children.flatMap(paneIds)
}

/** The id of the pane a tab is in; -1 if it is not open. */
export function paneOf(state: TabsState, id: string): number {
  return paneIds(state.layout).find((pane) => state.panes[pane]?.tabs.includes(id)) ?? -1
}

/**
 * `layout` without the panes `keep` says no to: a split with one part left is replaced by that
 * part, and a split inside a split of the same direction is merged into it. Null: nothing left.
 */
function prune(layout: Layout, keep: (pane: number) => boolean): Layout | null {
  if (layout.type === "pane") return keep(layout.id) ? layout : null
  const children: Layout[] = []
  const sizes: number[] = []
  layout.children.forEach((child, i) => {
    const kept = prune(child, keep)
    if (!kept) return
    if (kept.type === "split" && kept.dir === layout.dir) {
      kept.children.forEach((grandchild, j) => {
        children.push(grandchild)
        sizes.push(layout.sizes[i] * kept.sizes[j])
      })
    } else {
      children.push(kept)
      sizes.push(layout.sizes[i])
    }
  })
  if (children.length === 0) return null
  if (children.length === 1) return children[0]
  const total = sizes.reduce((a, b) => a + b, 0)
  return { ...layout, children, sizes: sizes.map((size) => size / total) }
}

/** Drops panes without tabs; the focus moves to `focus` if given, else stays if it can. */
function normalize(state: TabsState, focus = state.focus): TabsState {
  const layout = prune(state.layout, (id) => (state.panes[id]?.tabs.length ?? 0) > 0)
  if (!layout) return state
  const ids = paneIds(layout)
  const panes = Object.fromEntries(ids.map((id) => [id, state.panes[id]]))
  return { ...state, layout, panes, focus: ids.includes(focus) ? focus : ids[0] }
}

/** The tabs of a session that has none yet: the chat alone. */
export function newTabs(): TabsState {
  return { tabs: [], panes: { 0: { tabs: [CHAT], active: CHAT } }, layout: { type: "pane", id: 0 }, focus: 0, next: 1 }
}

/** `pane` without tab `id`; if it showed it, it shows the next tab, else the one before. */
function without(pane: Pane, id: string): Pane {
  const index = pane.tabs.indexOf(id)
  if (index === -1) return pane
  const tabs = pane.tabs.filter((t) => t !== id)
  const active = pane.active === id ? (tabs[index] ?? tabs[index - 1] ?? "") : pane.active
  return { tabs, active }
}

/** Opens a tab (in the focused pane) if it is not open yet, and shows it. */
export function openTab(state: TabsState, tab: Tab): TabsState {
  if (paneOf(state, tab.id) !== -1) return showTab(state, tab.id)
  const focus = state.panes[state.focus] ? state.focus : paneIds(state.layout)[0]
  const pane = state.panes[focus]
  return {
    ...state,
    tabs: [...state.tabs, tab],
    panes: { ...state.panes, [focus]: { tabs: [...pane.tabs, tab.id], active: tab.id } },
    focus,
  }
}

/** Shows an open tab in its pane, and focuses that pane. */
export function showTab(state: TabsState, id: string): TabsState {
  const pane = paneOf(state, id)
  if (pane === -1) return state
  return { ...state, panes: { ...state.panes, [pane]: { ...state.panes[pane], active: id } }, focus: pane }
}

/** Focuses a pane: new tabs open there. */
export function focusPane(state: TabsState, pane: number): TabsState {
  return pane === state.focus || !state.panes[pane] ? state : { ...state, focus: pane }
}

/**
 * Stops showing a tab without closing it (a terminal keeps its shell): its pane shows the chat if
 * the chat is in it, else the tab's neighbour. Alone in its pane, it stays.
 */
export function hideTab(state: TabsState, id: string): TabsState {
  const index = paneOf(state, id)
  const pane = state.panes[index]
  if (!pane || pane.active !== id) return state
  const active = pane.tabs.includes(CHAT) && id !== CHAT ? CHAT : without(pane, id).active || id
  return { ...state, panes: { ...state.panes, [index]: { ...pane, active } } }
}

/**
 * Closes a tab (not the chat). If its pane showed it, the pane shows its neighbour ("neighbor":
 * the next tab, else the one before) or the chat if the chat is in it ("none"). A pane left
 * without tabs goes away.
 */
export function closeTab(state: TabsState, id: string, next: "neighbor" | "none"): TabsState {
  const index = paneOf(state, id)
  if (index === -1 || id === CHAT) return state
  const pane = state.panes[index]
  let rest = without(pane, id)
  if (pane.active === id && next === "none" && rest.tabs.includes(CHAT)) rest = { ...rest, active: CHAT }
  const preview = state.preview === id ? null : state.preview
  return normalize({ ...state, tabs: state.tabs.filter((t) => t.id !== id), panes: { ...state.panes, [index]: rest }, preview })
}

/**
 * Moves a tab to pane `to`, before the tab at `index` of that pane's bar (as it is before the
 * move), and shows it there. A pane left without tabs goes away.
 */
export function moveTab(state: TabsState, id: string, to: number, index: number): TabsState {
  const from = paneOf(state, id)
  if (from === -1 || !state.panes[to]) return state
  const panes = { ...state.panes, [from]: without(state.panes[from], id) }
  let at = index
  if (from === to && state.panes[from].tabs.indexOf(id) < index) at -= 1
  const tabs = [...panes[to].tabs]
  tabs.splice(Math.min(Math.max(at, 0), tabs.length), 0, id)
  panes[to] = { tabs, active: id }
  return normalize({ ...state, panes }, to)
}

/** `layout` with `added` next to pane `target`, in a split of direction `dir` (first: before it). */
function insertBeside(layout: Layout, target: number, added: Layout, dir: "row" | "column", first: boolean, splitId: number): Layout {
  if (layout.type === "pane") {
    if (layout.id !== target) return layout
    // A new split of the pane's space, half and half.
    return { type: "split", id: splitId, dir, children: first ? [added, layout] : [layout, added], sizes: [0.5, 0.5] }
  }
  const index = layout.children.findIndex((child) => child.type === "pane" && child.id === target)
  if (index !== -1 && layout.dir === dir) {
    // A part of a split in the same direction: the new pane takes half of the target's share.
    const children = [...layout.children]
    const sizes = [...layout.sizes]
    const half = sizes[index] / 2
    sizes[index] = half
    const at = first ? index : index + 1
    children.splice(at, 0, added)
    sizes.splice(at, 0, half)
    return { ...layout, children, sizes }
  }
  return { ...layout, children: layout.children.map((child) => insertBeside(child, target, added, dir, first, splitId)) }
}

/**
 * Shows a tab in a new pane on one side of pane `target` (left, right, above or below it), which
 * gives it half of its space. A tab alone in its pane cannot split that pane.
 */
export function splitTab(state: TabsState, id: string, target: number, side: Side): TabsState {
  const from = paneOf(state, id)
  if (from === -1 || !state.panes[target]) return state
  if (from === target && state.panes[from].tabs.length === 1) return state
  const pane = state.next
  const panes = { ...state.panes, [from]: without(state.panes[from], id), [pane]: { tabs: [id], active: id } }
  const dir = side === "left" || side === "right" ? "row" : "column"
  const layout = insertBeside(state.layout, target, { type: "pane", id: pane }, dir, side === "left" || side === "top", state.next + 1)
  return normalize({ ...state, panes, layout, next: state.next + 2 }, pane)
}

/**
 * Moves the line between parts `index` and `index + 1` of split `split` to `boundary` (a share of
 * the split's space from its start), keeping each of the two at least `min` of it.
 */
export function resizeSplit(state: TabsState, split: number, index: number, boundary: number, min: number): TabsState {
  const resize = (layout: Layout): Layout => {
    if (layout.type === "pane") return layout
    if (layout.id !== split) return { ...layout, children: layout.children.map(resize) }
    const start = layout.sizes.slice(0, index).reduce((a, b) => a + b, 0)
    const end = start + layout.sizes[index] + layout.sizes[index + 1]
    if (end - start < 2 * min) return layout
    const at = Math.min(Math.max(boundary, start + min), end - min)
    const sizes = [...layout.sizes]
    sizes[index] = at - start
    sizes[index + 1] = end - at
    return { ...layout, sizes }
  }
  return { ...state, layout: resize(state.layout) }
}

/** Gives the parts of split `split` equal shares. */
export function evenSplit(state: TabsState, split: number): TabsState {
  const even = (layout: Layout): Layout =>
    layout.type === "pane"
      ? layout
      : layout.id === split
        ? { ...layout, sizes: layout.sizes.map(() => 1 / layout.sizes.length) }
        : { ...layout, children: layout.children.map(even) }
  return { ...state, layout: even(state.layout) }
}

/** A box as shares of the whole area. */
export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** A line between two parts of a split, where it can be dragged. */
export interface Divider {
  split: number
  /** The line is after part `index`. */
  index: number
  dir: "row" | "column"
  /** The split's box, and the line's place in it (a share from its start). */
  box: Rect
  at: number
}

/** Where each pane is, and the lines between the parts of every split. */
export function layoutBoxes(layout: Layout): { panes: Map<number, Rect>; dividers: Divider[] } {
  const panes = new Map<number, Rect>()
  const dividers: Divider[] = []
  const walk = (node: Layout, box: Rect) => {
    if (node.type === "pane") {
      panes.set(node.id, box)
      return
    }
    let start = 0
    node.children.forEach((child, i) => {
      const size = node.sizes[i]
      walk(
        child,
        node.dir === "row"
          ? { left: box.left + start * box.width, top: box.top, width: size * box.width, height: box.height }
          : { left: box.left, top: box.top + start * box.height, width: box.width, height: size * box.height }
      )
      start += size
      if (i < node.children.length - 1) dividers.push({ split: node.id, index: i, dir: node.dir, box, at: start })
    })
  }
  walk(layout, { left: 0, top: 0, width: 1, height: 1 })
  return { panes, dividers }
}
