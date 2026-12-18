import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowDownIcon, PanelLeftIcon } from "lucide-react"

import { AgentChoice } from "@/components/agent-choice"
import { AppSettings, type SettingsTab } from "@/components/app-settings"
import { SearchPalette } from "@/components/search-palette"
import { ChatEntry, type SubagentLinks } from "@/components/chat-entry"
import { OutlinePanel, PinnedPrompt, useConversationNav } from "@/components/conversation-nav"
import { BranchPicker } from "@/components/branch-picker"
import { ChangesPanel } from "@/components/changes-panel"
import { DiffTab } from "@/components/diff-tab"
import { FileTab } from "@/components/file-tab"
import { FolderContext } from "@/components/image-thumb"
import { AutoApproveContext } from "@/lib/auto-approve"
import { ProjectPicker } from "@/components/project-picker"
import { ForkButton } from "@/components/fork-button"
import { Logo } from "@/components/logo"
import { NotificationPrompt } from "@/components/notification-controls"
import { PlanButton } from "@/components/plan-panel"
import { ContextStatus, QuotaStatus, StatusBar } from "@/components/status-bar"
import { AgentIcon } from "@/components/agent-icon"
import { highestLimit } from "@/lib/quota"
import { PromptInput } from "@/components/prompt-input"
import { RepoChip, RepoSelect } from "@/components/repo-chip"
import { FilesPanel, type TreeRoot } from "@/components/files-panel"
import type { RightPanel } from "@/components/right-bar"
import { SidePanel, SidePanelToggle, SubagentList, type SideView, type SideViewInfo } from "@/components/side-panel"
import { TAB_DRAG_TYPE, TabBar, type TabItem } from "@/components/tab-bar"
import { TangoSpinner } from "@/components/tango-spinner"
import { subagentTitle } from "@/components/subagent-card"
import { CHAT, closeTab, evenSplit, focusPane, hideTab, layoutBoxes, keepTab, moveTab, newTabs, openKeptTab, openTab, previewTab, diffTab, fileTab, paneIds, paneOf, resizeSplit, showTab, splitTab, subagentTab, terminalTab, type DiffSource, type Divider, type Rect, type Side, type Tab, type TabsState } from "@/lib/tabs"
import { blockPicker, emptySelection, signatureOf, type CommitSelection } from "@/lib/commit-selection"
import { SessionSidebar } from "@/components/session-sidebar"
import { SubagentPanel } from "@/components/subagent-panel"
import { ToolGroup } from "@/components/tool-group"
import { TerminalPanel } from "@/components/terminal-panel"
import { ThinkingIndicator } from "@/components/thinking-indicator"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import {
  isSubagentActive,
  isWaitingForAnswer,
  subagentWaiting,
  useAgent,
  type ChangedFile,
  type ChatEntry as Entry,
  type CommitPart,
  workingDiffKey,
  commitDiffKey,
} from "@/lib/agent"
import { useNotifications, useNotificationSetting } from "@/lib/notifications"
import { commitMessagePrompt, extractCommitMessage } from "@/lib/commit-message"
import { groupToolCalls, type GroupEntry } from "@/lib/tool-groups"
import { useSetting } from "@/lib/settings"
import { cn } from "@/lib/utils"
import { actionForEvent, hasCommandModifier, isEditableTarget, useKeybinds } from "@/lib/keybinds"

/** How far from the end of the conversation (px) the "Go to bottom" button shows. */
const GO_TO_BOTTOM_DISTANCE = 200

/** Where a dragged tab lands on the content: pane `pane`, or a new pane on one side of it. */
type DropTarget = { pane: number; side: Side | null }

/** The height of a pane's tab bar. */
const BAR_HEIGHT = "2.5rem"

/** Where the side panel's state (open, view) and width are kept for the window. */
const SIDE_PANEL_KEY = "tango.sidePanel"
const SIDE_WIDTH_KEY = "tango.sidePanelWidth"
const SIDE_VIEWS: SideView[] = ["git", "files", "outline", "subagent"]

function readSidePanel(): { open: boolean; view: SideView } {
  try {
    const stored = JSON.parse(localStorage.getItem(SIDE_PANEL_KEY) ?? "null")
    if (stored && typeof stored.open === "boolean" && SIDE_VIEWS.includes(stored.view)) return stored
  } catch {
    // A missing or broken value: the default.
  }
  return { open: false, view: "git" }
}

/** The side panel is 260 px wide at least, and at most 60 % of the window. */
const clampSideWidth = (width: number) => Math.round(Math.min(Math.max(width, 260), window.innerWidth * 0.6))

/** The smallest width or height a pane can be resized to, in px. */
const MIN_PANE_PX = 160

/** A conversation renders its last this many items first (see renderFrom in App). */
const TAIL_ITEMS = 40
/** Then the earlier ones, this many at a time, every CHUNK_DELAY_MS. */
const CHUNK_ITEMS = 60
const CHUNK_DELAY_MS = 16



/** A running glide of the conversation to its end (followEnd). */
interface Glide {
  frame: number
  last: number
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
/** How fast a glide closes the gap to the end: 63 % of it in this many ms. */
const GLIDE_TIME = 90

/**
 * Moves the conversation to its end. A glide, not the browser's smooth scroll: every frame it
 * moves a share of the way and reads the end again, which a running reply moves and messages
 * change when they get their real height on coming into view (content-visibility). Jumps for a
 * replayed history, a gap taller than the view, or reduced motion. Stops once `following` is
 * false (the user scrolled up).
 */
function followEnd(el: HTMLElement, glide: Glide, instant: boolean, following: () => boolean) {
  const gap = () => el.scrollHeight - el.clientHeight - el.scrollTop
  if (instant || reducedMotion.matches || gap() > el.clientHeight) {
    cancelAnimationFrame(glide.frame)
    glide.frame = 0
    el.scrollTop = el.scrollHeight
    return
  }
  // A glide on its way reads the new end itself.
  if (glide.frame || gap() <= 1) return
  glide.last = performance.now()
  const step = (now: number) => {
    glide.frame = 0
    if (!following()) return
    const left = gap()
    if (left <= 1) {
      el.scrollTop = el.scrollHeight
      return
    }
    const elapsed = Math.min(now - glide.last, 50)
    glide.last = now
    el.scrollTop += Math.max(1, left * (1 - Math.exp(-elapsed / GLIDE_TIME)))
    glide.frame = requestAnimationFrame(step)
  }
  glide.frame = requestAnimationFrame(step)
}

export function App() {
  const agent = useAgent()
  const { status, cwd, setCwd, entries, running, session, pending } = agent
  const connected = status === "connected"
  const notifications = useNotificationSetting()
  useNotifications(agent.sessions, agent.openSession, notifications.enabled)
  // The code font size setting (diffs and code blocks) is a CSS variable on the page.
  const codeSize = useSetting("codeSize") ?? 12
  useEffect(() => {
    document.documentElement.style.setProperty("--code-size", `${codeSize}px`)
  }, [codeSize])
  /** The open session, once it is saved (on its first prompt). */
  const saved = session
    ? agent.sessions.find((s) => s.id === session.sessionId)
    : undefined
  const canCompact = agent.commands.some((c) => c.name === "compact") && !running
  const subagentList = Object.values(agent.subagents)
  // A subagent's question holds up the reply too.
  const waitingForAnswer = isWaitingForAnswer(entries) || subagentList.some(subagentWaiting)
  // A new, empty conversation: its agent and folder are chosen in the middle of the page.
  const isNew = connected && entries.length === 0 && !running && !agent.opening
  // Forking opens another session: not while this one replies or a session starts.
  const canFork = connected && !running && !pending
  /** The search box (Cmd+K) and the app settings dialog, which the search opens at a tab too. */
  const [searchOpen, setSearchOpen] = useState(false)
  const [appSettingsOpen, setAppSettingsOpen] = useState(false)
  const [appSettingsTab, setAppSettingsTab] = useState<SettingsTab>("general")
  /** The prompt bar's settings dialog (Settings2): its button and the context ring open it. */
  const [settingsOpen, setSettingsOpen] = useState(false)
  // While an agent starts (pending) the project, the sessions and git stay usable: the server
  // calls the start off when something else is chosen. Only a running reply locks them.
  const projectPicker = (variant: "status" | "outline") => (
    <ProjectPicker
      cwd={cwd}
      projects={agent.projects}
      disabled={!connected || running}
      onOpen={setCwd}
      onCreate={agent.createProject}
      onAddFolder={agent.addProjectFolder}
      onRemoveFolder={agent.removeProjectFolder}
      onRename={agent.renameProject}
      onDelete={agent.deleteProject}
      sessions={agent.sessions}
      variant={variant}
      className={variant === "outline" ? "w-full" : undefined}
    />
  )
  // Open by default on wide windows only.
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia("(min-width: 1024px)").matches)
  // The tabs (lib/tabs.ts) of each session, by connector and session id, as the user left them:
  // opening a session again brings back its tabs and their layout. A conversation without a
  // session yet keys on its number. Terminals belong to their session too; their shells keep
  // running while another session is on screen.
  const [tabsBySession, setTabsBySession] = useState<Record<string, TabsState>>({})
  // By the session's id alone: it stays when the conversation moves to another agent.
  const sessionKey = session ? session.sessionId : `new:${agent.conversation}`
  const keysRef = useRef({ session: sessionKey, conversation: `new:${agent.conversation}` })
  useEffect(() => {
    keysRef.current = { session: sessionKey, conversation: `new:${agent.conversation}` }
  })
  // Stable: memoized callbacks (openSubagent) use it. Changes go to the session on screen; once
  // it has its session, the tabs kept under the conversation's number are dropped.
  const setTabsState = useCallback((next: TabsState) => {
    setTabsBySession((all) => {
      const { session: key, conversation } = keysRef.current
      const rest = key === conversation ? all : Object.fromEntries(Object.entries(all).filter(([k]) => k !== conversation))
      return { ...rest, [key]: next }
    })
  }, [])
  const hasRepo = Boolean(agent.changes) || agent.repos.length > 0
  const filesWritten = agent.workFiles.filter((f) => f.written).length
  // The Files panel's tree: the project's folder (the working one), then the folders linked to it.
  const project = cwd ? agent.projects.find((p) => p.root === cwd) : undefined
  const treeRoots: TreeRoot[] = cwd
    ? [
        // A project of older sessions starts in the user's own folder: shown as it is.
        project?.own
          ? { path: cwd, label: "Project files", own: true }
          : { path: cwd, label: project?.name ?? (cwd.split("/").filter(Boolean).pop() || cwd), own: false },
        ...(project?.folders ?? []).map((folder) => ({ path: folder, label: folder.split("/").filter(Boolean).pop() || folder, own: false })),
      ]
    : []
  // The newest subagent: the right bar's button opens it.
  const newestSubagent = subagentList.at(-1)
  const hasPrompts = entries.some((entry) => entry.role === "user" && !entry.choice)
  const shownItems = useMemo(() => groupToolCalls(entries), [entries])
  // A long conversation renders from its end: the last TAIL_ITEMS first, then the earlier ones
  // above them, CHUNK_ITEMS at a time, while the view stays where it is (CSS scroll anchoring).
  // `from` is the first item rendered; -1 until the conversation's first items arrived.
  const [windowState, setWindowState] = useState({ conversation: agent.conversation, from: -1 })
  if (windowState.conversation !== agent.conversation) setWindowState({ conversation: agent.conversation, from: -1 })
  const renderFrom = windowState.from === -1 ? Math.max(0, shownItems.length - TAIL_ITEMS) : windowState.from
  // The last entry that is neither a tool call nor a thought: a run of tool calls after it is
  // still going while the reply runs, and folds once the agent writes after it (ToolGroup).
  const lastText = entries.findLastIndex((entry) => entry.role !== "tool" && entry.role !== "thought")
  // Entries from this index on arrived while the conversation was on screen: they rise and fade in
  // (.chat-enter). A replayed history does not (null while it replays).
  const [live, setLive] = useState({ conversation: agent.conversation, from: agent.opening ? null : 0 })
  if (live.conversation !== agent.conversation || (live.from === null) !== agent.opening) {
    setLive({ conversation: agent.conversation, from: agent.opening ? null : entries.length })
  }
  const changedCount = agent.repos.reduce((sum, repo) => sum + repo.files, 0)
  // "Mention" in the Files panel: text for the prompt box.
  const [promptInsert, setPromptInsert] = useState<{ text: string; count: number } | undefined>(undefined)
  // The tabs of the session on screen; a session without tabs yet starts on the chat alone (a new
  // conversation that just got its session keeps the tabs it had before).
  const tabs: TabsState = tabsBySession[sessionKey] ?? tabsBySession[`new:${agent.conversation}`] ?? newTabs()
  // The git tab needs a repository, the files tab files, a subagent tab its subagent, the outline
  // prompts.
  const tabAvailable = (tab: Tab) =>
    tab.kind === "git"
      ? hasRepo
      : tab.kind === "files"
        ? cwd !== null
        : tab.kind === "outline"
          ? hasPrompts
          : tab.kind === "subagent"
            ? Boolean(tab.subagent && agent.subagents[tab.subagent])
            : true
  const tabById = new Map(tabs.tabs.map((tab) => [tab.id, tab]))
  const available = (id: string) => id === CHAT || Boolean(tabById.get(id) && tabAvailable(tabById.get(id)!))
  // The panes in reading order (the first at the top left): their tabs that can show now, and the
  // one each shows. A pane with none of them shows nothing until one can.
  const { panes: paneBoxes, dividers } = layoutBoxes(tabs.layout)
  const panes = paneIds(tabs.layout).map((id) => {
    const pane = tabs.panes[id]
    const ids = pane.tabs.filter(available)
    const active = ids.includes(pane.active) ? pane.active : ids.includes(CHAT) ? CHAT : (ids[0] ?? "")
    return { id, ids, active, rect: paneBoxes.get(id)! }
  })
  // The pane of each shown tab.
  const shownAt = new Map(panes.map((pane) => [pane.active, pane]))
  const shownPanels = panes.flatMap((pane) => tabById.get(pane.active) ?? [])
  // The chat's pane shows another tab: the chat stays mounted underneath (its scroll position kept).
  const panelOpen = !shownAt.has(CHAT)
  const terminals = tabs.tabs.filter((tab) => tab.kind === "terminal")
  // The terminals of all sessions (each id once: a new conversation's tabs may also be stored
  // under its session).
  const allTerminals = [
    ...new Map(
      [...Object.values(tabsBySession), tabs].flatMap((state) => state.tabs.filter((tab) => tab.kind === "terminal")).map((tab) => [tab.id, tab])
    ).values(),
  ]
  const tabItems = new Map<string, TabItem>(
    tabs.tabs.map((tab) => {
      const subagent = tab.subagent ? agent.subagents[tab.subagent] : undefined
      const terminalIndex = terminals.indexOf(tab)
      const label =
        tab.kind === "git"
          ? "Git"
          : tab.kind === "files"
            ? "Files"
            : tab.kind === "outline"
              ? "Outline"
              : subagent
                ? subagentTitle(subagent)
                : terminalIndex <= 0
                  ? "Terminal"
                  : `Terminal ${terminalIndex + 1}`
      // A diff or file: its name, the full path (and the commit) in the tooltip.
      const file = tab.diff?.path ?? tab.path
      if ((tab.kind === "diff" || tab.kind === "file") && file) {
        const name = file.slice(file.lastIndexOf("/") + 1)
        const title = tab.diff?.kind === "commit" ? `${file} in ${tab.diff.hash.slice(0, 7)}` : file
        const item: TabItem = { id: tab.id, kind: tab.kind, label: name, title, preview: tabs.preview === tab.id }
        return [tab.id, item] as const
      }
      const item: TabItem = { id: tab.id, kind: tab.kind, label, working: subagent ? isSubagentActive(subagent) : false }
      return [tab.id, item] as const
    })
  )
  const pct = (fraction: number) => `${fraction * 100}%`
  // A pane's bar: at the top of its space.
  const barStyle = (rect: Rect) => ({ left: pct(rect.left), top: pct(rect.top), width: pct(rect.width), height: BAR_HEIGHT })
  // The box of a tab's content: its pane's space below the bar; hidden while the pane shows
  // another tab (the chat stays, under the tab that covers it, to keep its scroll position). A
  // click in it focuses the pane (new tabs open there).
  const paneBox = (id: string, className?: string) => {
    const pane = panes.find((p) => p.ids.includes(id))
    const hidden = !pane || (pane.active !== id && id !== CHAT)
    return {
      style: pane
        ? {
            left: pct(pane.rect.left),
            width: pct(pane.rect.width),
            top: `calc(${pct(pane.rect.top)} + ${BAR_HEIGHT})`,
            height: `calc(${pct(pane.rect.height)} - ${BAR_HEIGHT})`,
          }
        : undefined,
      onPointerDownCapture: pane ? () => setTabsState(focusPane(tabs, pane.id)) : undefined,
      className: cn("absolute", hidden && "hidden", className),
    }
  }
  // Dragging a line between two parts of a split: the line follows the pointer; each part keeps
  // at least MIN_PANE_PX.
  const contentAreaRef = useRef<HTMLDivElement>(null)
  const [resizing, setResizing] = useState<Divider | null>(null)
  const resizeTo = (divider: Divider, event: React.PointerEvent) => {
    const area = contentAreaRef.current?.getBoundingClientRect()
    if (!area) return
    const row = divider.dir === "row"
    const length = row ? divider.box.width * area.width : divider.box.height * area.height
    const offset = row ? event.clientX - area.left - divider.box.left * area.width : event.clientY - area.top - divider.box.top * area.height
    setTabsState(resizeSplit(tabs, divider.split, divider.index, offset / length, MIN_PANE_PX / length))
  }
  // The tab being dragged (TabBar), while it is.
  const [dragging, setDragging] = useState<string | null>(null)
  // Where it would land on the content: a new pane on one side, or into a pane.
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  // A terminal is started when its tab opens and kept (its shell runs while it is hidden).
  const terminalCount = useRef(0)
  const newTerminal = (state: TabsState = tabs) => {
    terminalCount.current += 1
    setTabsState(openTab(state, terminalTab(terminalCount.current, cwd ?? "")))
  }
  // Diffs and files open in the focused pane: a click in the preview tab (lib/tabs.ts), a double
  // click in a tab of its own.
  const openDiff = (diff: DiffSource, keep: boolean) =>
    setTabsState(keep ? openKeptTab(tabs, diffTab(diff)) : previewTab(tabs, diffTab(diff)))
  const openFile = (path: string, keep: boolean) =>
    setTabsState(keep ? openKeptTab(tabs, fileTab(path)) : previewTab(tabs, fileTab(path)))
  // The repository of the Git view's changes: a changed file's diff tab asks for its diff there.
  const changesRoot = agent.changesRepo ?? agent.selectedRepo ?? agent.repos[0]?.root ?? null
  // What the next commit takes. Kept here, so the Git view and a changed file's diff tab tick the
  // same files and blocks; it starts afresh after each commit or stash, and in another repository.
  const selectionKey = `${agent.changesRepo}-${agent.commit.count}-${agent.stashResult.count}`
  const [selectionState, setSelectionState] = useState<{ key: string; selection: CommitSelection }>(() => ({
    key: selectionKey,
    selection: emptySelection(),
  }))
  if (selectionState.key !== selectionKey) setSelectionState({ key: selectionKey, selection: emptySelection() })
  const commitSelection = selectionState.selection
  const setCommitSelection = (selection: CommitSelection) => setSelectionState({ key: selectionKey, selection })
  // The diffs and the file shown in tabs now: their rows in the side panel are marked.
  const shownDiffs = shownPanels.flatMap((tab) => (tab.kind === "diff" && tab.diff ? [tab.diff] : []))
  const shownWorking = shownDiffs.find((d) => d.kind === "working" && d.repo === changesRoot)?.path ?? null
  const shownCommit = shownDiffs.flatMap((d) => (d.kind === "commit" ? [{ hash: d.hash, path: d.path }] : []))[0] ?? null
  const shownFile = shownPanels.find((tab) => tab.kind === "file")?.path ?? null
  // The side panel (components/side-panel.tsx): open or not, the view it shows and its width, kept
  // for the window.
  const [sidePanel, setSidePanel] = useState<{ open: boolean; view: SideView }>(readSidePanel)
  useEffect(() => {
    localStorage.setItem(SIDE_PANEL_KEY, JSON.stringify(sidePanel))
  }, [sidePanel])
  const [sidePanelWidth, setSidePanelWidth] = useState(() => clampSideWidth(Number(localStorage.getItem(SIDE_WIDTH_KEY)) || 360))
  const [resizingSide, setResizingSide] = useState(false)
  // The views it offers now: Git with a repository, Files with files, Outline with prompts,
  // Subagents with subagents.
  const subagentsWorking = subagentList.filter(isSubagentActive).length
  const sideViews: SideViewInfo[] = [
    ...(hasRepo
      ? [{ id: "git" as const, hint: changedCount > 0 ? `${changedCount} changed file${changedCount === 1 ? "" : "s"} · history · stash` : "Changes, history and stash", badge: changedCount }]
      : []),
    ...(cwd !== null
      ? [{ id: "files" as const, hint: filesWritten > 0 ? `The project's files · ${filesWritten} written by the agent` : "The project's files", badge: filesWritten }]
      : []),
    ...(hasPrompts ? [{ id: "outline" as const, hint: "The prompts of this conversation (Alt+↑ / ↓)" }] : []),
    ...(subagentList.length > 0
      ? [{ id: "subagent" as const, hint: subagentsWorking > 0 ? `${subagentsWorking} of ${subagentList.length} working` : `${subagentList.length} started by the agent`, badge: subagentsWorking }]
      : []),
  ]
  // The view chosen, or the first one offered if it is not (no repository any more, say).
  const sideView: SideView = sideViews.some((v) => v.id === sidePanel.view) ? sidePanel.view : (sideViews[0]?.id ?? sidePanel.view)
  const sidePanelOpen = sidePanel.open && sideViews.length > 0
  const openSideView = (view: SideView) => {
    if (view === "git") {
      agent.refreshChanges()
      // New clones under the folder show up too.
      agent.refreshRepos()
    }
    setSidePanel({ open: true, view })
  }
  // A shortcut or a status bar chip: opens the side panel on that view; pressed again it closes
  // it. The terminal's opens or hides a terminal tab (its shell keeps running).
  const togglePanel = (panel: RightPanel) => {
    if (panel === "terminal") {
      const shown = shownPanels.find((tab) => tab.kind === "terminal")
      if (shown) return setTabsState(hideTab(tabs, shown.id))
      const last = terminals.at(-1)
      return last ? setTabsState(showTab(tabs, last.id)) : newTerminal()
    }
    if (sidePanelOpen && sideView === panel) return setSidePanel((p) => ({ ...p, open: false }))
    openSideView(panel)
  }
  // The keys of the actions (lib/keybinds.ts, set in the settings) work everywhere, also in the
  // prompt box and the terminal: caught before they reach them. A panel that cannot open now (no
  // repository, no prompts, no subagents) leaves its key alone, as does a plain key (no Ctrl, Alt
  // or Cmd) typed in a field. The theme's key is handled by the theme provider.
  const keybinds = useKeybinds()
  const shortcutRef = useRef<(event: KeyboardEvent) => void>(() => {})
  const onShortcut = (event: KeyboardEvent) => {
    const action = actionForEvent(event, keybinds)
    if (!action || action === "theme") return
    const binding = keybinds[action]
    if (binding && !hasCommandModifier(binding) && isEditableTarget(event.target)) return
    if (action === "search") {
      event.preventDefault()
      event.stopPropagation()
      setSearchOpen((open) => !open)
      return
    }
    // The tabs of the focused pane (the one clicked last), as its bar shows them.
    if (action === "previousTab" || action === "nextTab" || action === "closeTab") {
      const pane = panes.find((p) => p.id === tabs.focus) ?? panes[0]
      event.preventDefault()
      event.stopPropagation()
      if (!pane?.active) return
      if (action === "closeTab") {
        // The chat cannot be closed.
        if (pane.active !== CHAT) setTabsState(closeTab(tabs, pane.active, "neighbor"))
        return
      }
      if (pane.ids.length < 2) return
      const index = pane.ids.indexOf(pane.active)
      const step = action === "nextTab" ? 1 : -1
      setTabsState(showTab(tabs, pane.ids[(index + step + pane.ids.length) % pane.ids.length]))
      return
    }
    const available =
      action === "terminal" ||
      (action === "git" && hasRepo) ||
      (action === "files" && cwd !== null) ||
      (action === "outline" && hasPrompts) ||
      (action === "subagent" && Boolean(newestSubagent))
    if (!available) return
    event.preventDefault()
    event.stopPropagation()
    togglePanel(action)
  }
  // The listener reads the latest state through the ref.
  useEffect(() => {
    shortcutRef.current = onShortcut
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => shortcutRef.current(event)
    window.addEventListener("keydown", listener, true)
    return () => window.removeEventListener("keydown", listener, true)
  }, [])
  /** Shows a subagent's work in a tab of the right pane. */
  const tabsRef = useRef(tabs)
  useEffect(() => {
    tabsRef.current = tabs
  })
  const openSubagent = useCallback((id: string) => {
    setTabsState(openTab(tabsRef.current, subagentTab(id)))
  }, [setTabsState])
  // openSubagent is stable, so the (memoized) chat entries skip re-rendering when a panel or the
  // sidebar opens; that matters in long conversations.
  const links: SubagentLinks = {
    subagents: agent.subagents,
    selected: shownPanels.find((tab) => tab.kind === "subagent")?.subagent ?? null,
    onOpen: openSubagent,
  }
  // The commit message: the button asks the agent in the chat, and its reply, once it holds a
  // commit block, fills the message field of the Changes panel. `from` is where its entries start.
  const [write, setWrite] = useState<{ conversation: number; from: number } | null>(null)
  const writeFrom = write?.conversation === agent.conversation ? write.from : null
  const writeReplies = writeFrom === null ? [] : entries.slice(writeFrom).filter((e) => e.role === "agent")
  const writtenMessage =
    writeReplies.map((e) => extractCommitMessage(e.text)).findLast((m) => m !== null) ?? null
  const writeState =
    writeFrom === null
      ? "idle"
      : writtenMessage !== null
        ? "done"
        : running
          ? "writing"
          : writeReplies.length > 0
            ? "missing"
            : "idle"
  const writeCommitMessage = (files: ChangedFile[]) => {
    if (agent.send(commitMessagePrompt(files))) {
      setWrite({ conversation: agent.conversation, from: entries.length })
    }
  }
  const commitFiles = (files: string[], message: string, parts: CommitPart[]) => {
    setWrite(null) // the next commit starts with an empty message
    agent.commitFiles(files, message, parts)
  }
  // A running tool shows its own spinner, so no "Thinking…" below it.
  const last = entries.at(-1)
  const toolRunning =
    (last?.role === "tool" && (last.call.status === "pending" || last.call.status === "in_progress")) ||
    // A working subagent's card shows what it does.
    (last?.role === "subagent" && agent.subagents[last.id] && isSubagentActive(agent.subagents[last.id]))

  // Follow new messages while the user is at the bottom; leave them alone if they scrolled up.
  const conversationRef = useRef<HTMLElement>(null)
  const atBottomRef = useRef(true)
  // The scroll position at the last scroll event: only a scroll up leaves the end (see onScroll).
  const lastScrollTopRef = useRef(0)
  // Scrolled well away from the end: a "Go to bottom" button shows above the prompt box.
  const [awayFromBottom, setAwayFromBottom] = useState(false)
  // A jump, not a smooth scroll: a running reply moves the end, and messages only get their real
  // height when they come into view (content-visibility), so a smooth scroll stops short. The
  // jump is repeated for a few frames until the end stays put, and new text is followed again.
  const goToBottom = () => {
    const el = conversationRef.current
    if (!el) return
    atBottomRef.current = true
    setAwayFromBottom(false)
    let frames = 0
    const step = () => {
      el.scrollTop = el.scrollHeight
      if (++frames < 10 && el.scrollHeight - el.scrollTop - el.clientHeight > 1) requestAnimationFrame(step)
    }
    step()
  }
  const contentRef = useRef<HTMLDivElement>(null)
  const nav = useConversationNav(conversationRef, contentRef, entries, running)
  // Following new text glides to the end (followEnd); a replayed history jumps.
  const glideRef = useRef<Glide>({ frame: 0, last: 0 })
  const opening = agent.opening
  // An opened session's history is hidden while it replays and until the view sits at its end
  // (the messages get their real height only when laid out), then shown there at once: no scroll
  // through it from the top.
  const [reveal, setReveal] = useState({ conversation: agent.conversation, shown: !opening })
  if (reveal.conversation !== agent.conversation) setReveal({ conversation: agent.conversation, shown: !opening })
  // Replays again (the agent's history replaces the stored copy): hidden again until settled.
  else if (opening && reveal.shown) setReveal({ ...reveal, shown: false })
  const settling = !reveal.shown
  // The first items are here (not replaying any more): the window's start stays put from now
  // on, so new items append, and the earlier ones fill in above once the view shows.
  if (windowState.from === -1 && shownItems.length > 0 && !opening) {
    setWindowState({ ...windowState, from: Math.max(0, shownItems.length - TAIL_ITEMS) })
  }
  useEffect(() => {
    if (windowState.from <= 0 || settling || opening) return
    const timer = setTimeout(
      () => setWindowState((w) => ({ ...w, from: Math.max(0, w.from - CHUNK_ITEMS) })),
      CHUNK_DELAY_MS
    )
    return () => clearTimeout(timer)
  }, [windowState.from, settling, opening])
  // Earlier items added above: at the end, stay there before the page is drawn (scroll anchoring
  // alone sometimes misses with items whose height is only estimated).
  useLayoutEffect(() => {
    const el = conversationRef.current
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight
  }, [renderFrom])
  const settlingRef = useRef(settling)
  useEffect(() => {
    settlingRef.current = settling
  })
  useEffect(() => {
    if (!settling || opening) return
    const el = conversationRef.current
    // Jump to the end each frame until its height stays put for 3 frames (at most 30 frames).
    let frames = 0
    let still = 0
    let height = -1
    let frame = 0
    const step = () => {
      if (el) {
        el.scrollTop = el.scrollHeight
        still = el.scrollHeight === height ? still + 1 : 0
        height = el.scrollHeight
      }
      if (!el || still >= 3 || ++frames >= 30) {
        atBottomRef.current = true
        setReveal((r) => ({ ...r, shown: true }))
        return
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [settling, opening])
  useEffect(() => {
    const el = conversationRef.current
    if (el && atBottomRef.current) followEnd(el, glideRef.current, opening || settling, () => atBottomRef.current)
  }, [entries, agent.subagents, running, opening, settling])
  // Also when the content changes size without new entries (a message laid out when it comes into
  // view, an image or a highlighted code block loading, a tool group opened or folded), or the
  // conversation area itself does (the row above the prompt box appears, the prompt box grows):
  // stay at the end while there. Away from it, a change in size only hides "Go to bottom" (the end
  // came near, e.g. a group below was folded), never shows it: opening a group is not scrolling away.
  useEffect(() => {
    const el = conversationRef.current
    const content = contentRef.current
    if (!el || !content) return
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current) {
        followEnd(el, glideRef.current, settlingRef.current, () => atBottomRef.current)
        return
      }
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight
      if (distance < 40) atBottomRef.current = true
      if (distance <= GO_TO_BOTTOM_DISTANCE) setAwayFromBottom(false)
    })
    observer.observe(content)
    observer.observe(el)
    const glide = glideRef.current
    return () => {
      observer.disconnect()
      cancelAnimationFrame(glide.frame)
      glide.frame = 0
    }
  }, [])

  // The reply whose choices (lib/reply-blocks.ts) can still be answered: the latest one, once it is done
  // and nothing was sent after it.
  const lastReply = entries.findLastIndex((entry) => entry.role === "agent")
  const choosable =
    !running && lastReply !== -1 && !entries.slice(lastReply + 1).some((entry) => entry.role === "user")
      ? lastReply
      : -1
  const send = agent.send
  const choose = useCallback(
    (text: string, kind: "choice" | "input" = "choice") =>
      void send(text, [], kind === "input" ? { input: true } : { choice: true }),
    [send]
  )
  const quickReply = useCallback((text: string) => void send(text), [send])
  // What a request card needs to approve an MCP server for the agent it asks for.
  const { autoApprove, setAutoApprove } = agent
  const autoApproveConnectorId = agent.connector?.id ?? null
  const autoApproveContext = useMemo(
    () => ({
      connectorId: autoApproveConnectorId,
      isApproved: (server: string) =>
        autoApproveConnectorId !== null && (autoApprove.mcp[autoApproveConnectorId] ?? []).includes(server),
      approve: (server: string) => {
        if (autoApproveConnectorId === null) return
        const servers = autoApprove.mcp[autoApproveConnectorId] ?? []
        if (servers.includes(server)) return
        setAutoApprove({ ...autoApprove, mcp: { ...autoApprove.mcp, [autoApproveConnectorId]: [...servers, server] } })
      },
    }),
    [autoApprove, autoApproveConnectorId, setAutoApprove]
  )

  // The agent's icon in the status bar, in front of its plan limit or context use.
  const agentMark = agent.connector && (highestLimit(agent.quota) || agent.usage) && (
    <span title={agent.connector.name} className="flex shrink-0 items-center">
      <AgentIcon connectorId={agent.connector.id} className="size-3.5" />
      <span className="sr-only">{agent.connector.name}</span>
    </span>
  )

  // Shows and hides the sessions: beside the logo while they show, else at the start of the tabs.
  const sessionsToggle = (
    <Button
      variant="ghost"
      size="icon-sm"
      className="hover:bg-sidebar-accent"
      aria-label={sidebarOpen ? "Hide sessions" : "Show sessions"}
      aria-expanded={sidebarOpen}
      onClick={() => setSidebarOpen((open) => !open)}
    >
      <PanelLeftIcon />
    </Button>
  )
  return (
    // Relative image paths in replies are resolved against the conversation's folder.
    <AutoApproveContext value={autoApproveContext}>
    <FolderContext value={cwd}>
    <div className="flex h-svh flex-col bg-sidebar text-sm">
    {/* The sessions, the tabs with what they show, and the right bar, edge to edge. */}
    <div className="flex min-h-0 flex-1 islands:gap-1.5 islands:p-1.5 islands:pb-0">
      {/* The logo, the sessions toggle and the sessions. Slides in and out: the width (and the gap,
          via the margin) animate to 0 while the list slides left; closed, it is inert. */}
      <div
        inert={!sidebarOpen}
        className={cn(
          "shrink-0 overflow-hidden border-sidebar-border transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none",
          sidebarOpen
            ? "w-68 border-r opacity-100 islands:w-64 islands:border-r-0"
            : "w-0 opacity-0 islands:-mr-1.5"
        )}
      >
        <div
          className={cn(
            "flex h-full w-68 flex-col gap-2 pt-1.5 pb-3 pl-4 islands:w-64 islands:pt-0.5 islands:pb-2 islands:pl-2 transition-transform duration-200 ease-out motion-reduce:transition-none",
            !sidebarOpen && "-translate-x-full"
          )}
        >
          <div className="flex h-8.5 shrink-0 items-center gap-2">
            <h1 className="shrink-0">
              <Logo className="h-6 w-auto" />
            </h1>
            {sessionsToggle}
          </div>
          <div className="min-h-0 flex-1">
            <SessionSidebar
              sessions={agent.sessions}
              projects={agent.projects}
              connectors={agent.connectors}
              current={session}
              cwd={cwd}
              // Also while a reply runs: that session works on in the background.
              disabled={!connected}
              onNew={agent.newSession}
              onOpen={agent.openSession}
              footer={
                <AppSettings
                  open={appSettingsOpen}
                  onOpenChange={setAppSettingsOpen}
                  tab={appSettingsTab}
                  onTabChange={setAppSettingsTab}
                  connectors={agent.connectors}
                  notifications={notifications}
                  autoApprove={agent.autoApprove}
                  onAutoApproveChange={agent.setAutoApprove}
                  models={agent.models}
                  agents={agent.agentLists}
                  listRefresh={agent.listRefresh}
                  onRefreshLists={agent.refreshLists}
                />
              }
              onRename={agent.renameSession}
              onDelete={agent.deleteSession}
            />
          </div>
        </div>
      </div>
      {/* The tabs at the top, the chat or the open tab below. */}
      <div className="flex min-w-0 flex-1 flex-col bg-background islands:overflow-hidden islands:rounded-xl islands:border">
        <div ref={contentAreaRef} className={cn("relative flex min-h-0 flex-1 flex-col", resizing && "select-none")}>
          {/* One bar per pane, at the top of its space. Above the drop layer: a tab dropped on a
              bar goes into its row of tabs. */}
          {panes.map((pane, place) => (
            <TabBar
              key={pane.id}
              style={barStyle(pane.rect)}
              className="absolute z-40 bg-background px-2 pt-1.5 pb-0.5 islands:px-1.5 islands:py-0"
              leading={place === 0 && !sidebarOpen ? sessionsToggle : undefined}
              trailing={
                !sidePanelOpen && sideViews.length > 0 && pane.rect.top === 0 && pane.rect.left + pane.rect.width > 0.999 ? (
                  <SidePanelToggle open={false} onToggle={() => setSidePanel((p) => ({ ...p, open: true }))} />
                ) : undefined
              }
              chat={{
                // The open session's name and agent; a double click renames it.
                title: saved?.title || "New session",
                connectorId: saved?.connectorId ?? agent.connector?.id ?? null,
                onRename: saved ? (title) => agent.renameSession(saved.connectorId, saved.id, title) : undefined,
              }}
              ids={pane.ids}
              items={tabItems}
              active={pane.active}
              onSelect={(id) => setTabsState(showTab(tabs, id))}
              onClose={(id) => setTabsState(closeTab(tabs, id, "neighbor"))}
              onKeep={(id) => setTabsState(keepTab(tabs, id))}
              onNewTerminal={() => newTerminal(focusPane(tabs, pane.id))}
              onDrag={(id) => {
                setDragging(id)
                setDropTarget(null)
              }}
              onDrop={(id, index) => {
                // `index` counts the tabs that can show; place it among all of the pane's tabs.
                const before = pane.ids[index]
                const all = tabs.panes[pane.id].tabs
                setTabsState(moveTab(tabs, id, pane.id, before === undefined ? all.length : all.indexOf(before)))
                // The tab may now be in another bar: its old element is gone and sends no dragend.
                setDragging(null)
                setDropTarget(null)
              }}
            />
          ))}
          {/* The lines between the parts of each split; dragged (or arrow keys) they resize them. */}
          {dividers.map((divider) => {
            const row = divider.dir === "row"
            const at = row
              ? { left: pct(divider.box.left + divider.at * divider.box.width), top: pct(divider.box.top), height: pct(divider.box.height) }
              : { top: pct(divider.box.top + divider.at * divider.box.height), left: pct(divider.box.left), width: pct(divider.box.width) }
            const active = resizing?.split === divider.split && resizing.index === divider.index
            return (
              <div
                key={`${divider.split}-${divider.index}`}
                role="separator"
                aria-label="Resize panes"
                aria-orientation={row ? "vertical" : "horizontal"}
                aria-valuenow={Math.round(divider.at * 100)}
                tabIndex={0}
                onPointerDown={(event) => {
                  event.preventDefault()
                  event.currentTarget.setPointerCapture(event.pointerId)
                  setResizing(divider)
                }}
                onPointerMove={(event) => {
                  if (active) resizeTo(divider, event)
                }}
                onPointerUp={() => setResizing(null)}
                onPointerCancel={() => setResizing(null)}
                onDoubleClick={() => setTabsState(evenSplit(tabs, divider.split))}
                onKeyDown={(event) => {
                  const back = row ? "ArrowLeft" : "ArrowUp"
                  const forward = row ? "ArrowRight" : "ArrowDown"
                  if (event.key !== back && event.key !== forward) return
                  event.preventDefault()
                  const area = contentAreaRef.current?.getBoundingClientRect()
                  const length = area ? (row ? divider.box.width * area.width : divider.box.height * area.height) : 1000
                  setTabsState(
                    resizeSplit(tabs, divider.split, divider.index, divider.at + (event.key === forward ? 0.05 : -0.05), MIN_PANE_PX / length)
                  )
                }}
                title="Drag to resize; double-click for equal sizes"
                style={at}
                className={cn(
                  "group absolute z-40 flex items-center justify-center outline-none",
                  row ? "w-2 -translate-x-1/2 cursor-col-resize" : "h-2 -translate-y-1/2 cursor-row-resize",
                  dragging && "pointer-events-none"
                )}
              >
                <span
                  className={cn(
                    "bg-border transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary",
                    row ? "h-full w-px" : "h-px w-full",
                    active && "bg-primary"
                  )}
                />
              </div>
            )
          })}
          {/* The chat: scrolls anywhere in its pane, the scrollbar at its edge; its content and
              the prompt stay a centred column. min-w-0: may shrink below its widest line. */}
          <div {...paneBox(CHAT, "flex flex-col")}>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 pb-3 pl-6">
            {status === "no token" && (
              <p className={cn("mx-auto w-full max-w-3xl text-muted-foreground", "pr-6")}>
                Open the link with <span className="font-mono">#token=</span> that the server prints
                on startup.
              </p>
            )}

            {status === "offline" && (
              <div role="status" className={cn("pr-6")}>
                <p className="mx-auto flex w-full max-w-3xl items-center gap-2 text-muted-foreground">
                  <Spinner className="size-3.5 motion-reduce:animate-none" aria-hidden />
                  Not connected to the backend. Reconnecting…
                </p>
              </div>
            )}
            {/* While an opened history replays out of sight. */}
            {settling && !panelOpen && (
              <div role="status" className="pointer-events-none absolute inset-x-0 top-1/3 flex items-center justify-center gap-2 text-muted-foreground">
                <TangoSpinner aria-hidden />
                <span className="shimmer motion-reduce:shimmer-none">Opening…</span>
              </div>
            )}

            <main
              ref={conversationRef}
              onScroll={(event) => {
                // Our own jumps to the end while an opened history settles.
                if (settlingRef.current) return
                const el = event.currentTarget
                const distance = el.scrollHeight - el.scrollTop - el.clientHeight
                // The event of our own scroll to the end arrives a frame later, when more content
                // (a tool card) may already have arrived below: measured then, it would look like
                // the user left the end, and the new content would stay out of view. So only a
                // scroll up leaves the end; reaching it again picks it back up.
                const scrolledUp = el.scrollTop < lastScrollTopRef.current
                lastScrollTopRef.current = el.scrollTop
                atBottomRef.current = distance < 40 || (atBottomRef.current && !scrolledUp)
                // Shows when the user scrolls up, away from the end; not when the end moved away
                // under them (a tool group opened below) and they scroll on down.
                if (distance <= GO_TO_BOTTOM_DISTANCE) setAwayFromBottom(false)
                else if (scrolledUp && !atBottomRef.current) setAwayFromBottom(true)
              }}
              aria-label="Conversation"
              // Another tab takes the whole view; the messages keep their layout and scroll position
              // underneath and come back with the Chat tab.
              inert={panelOpen}
              className={cn(
                "min-h-0 flex-1 overflow-y-auto transition-[padding,opacity] duration-200 motion-reduce:transition-none",
                "pr-6",
                panelOpen && "opacity-0",
                // An opened history replays out of sight; it shows once it sits at its end.
                settling && "invisible"
              )}
            >
              <PinnedPrompt nav={nav} />
              {/* A new, empty conversation: choose its agent (fixed from the first prompt on). */}
              {isNew && (
                <div className="mx-auto flex min-h-full w-full max-w-3xl items-center justify-center">
                  <AgentChoice
                    connectors={agent.connectors}
                    selectedId={agent.connector?.id ?? null}
                    session={session}
                    startErrors={agent.startErrors}
                    disabled={!connected}
                    onSelect={agent.selectConnector}
                    projectPicker={projectPicker("outline")}
                  />
                </div>
              )}
              <div ref={contentRef} className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 [&>*]:[content-visibility:auto] [&>*]:[contain-intrinsic-size:auto_80px]">
                {/* Tool calls in a row show as one collapsed row (lib/tool-groups.ts). */}
                {shownItems.slice(renderFrom).map((item) => {
                  // Keyed by the first entry, the same for a tool call and the group it becomes when
                  // the next call arrives: the row stays mounted and does not fade in again.
                  const first = item.type === "tools" ? item.indices[0] : item.index
                  const enter = live.from !== null && first >= live.from
                  if (item.type === "tools") {
                    const point = entries[item.indices.at(-1)!].forkPoint
                    return (
                      <div key={first} className={cn("flex flex-col gap-3 empty:hidden", enter && "chat-enter")}>
                        <ToolGroup
                          entries={item.indices.map((i) => entries[i] as GroupEntry)}
                          live={running && first > lastText}
                          animate={live.from !== null}
                          onAnswerPermission={agent.answerPermission}
                        />
                        {point !== undefined && <ForkButton point={point} disabled={!canFork} onFork={agent.fork} />}
                      </div>
                    )
                  }
                  const { index } = item
                  const entry = entries[index]
                  return (
                    <div key={first} className={cn("flex flex-col gap-3 empty:hidden", enter && "chat-enter")}>
                      <ChatEntry
                        anchor
                        entry={entry}
                        active={running && index === entries.length - 1}
                        onAnswerPermission={agent.answerPermission}
                        links={links}
                        onChoose={index === choosable ? choose : undefined}
                        onQuickReply={index === choosable ? quickReply : undefined}
                        chosen={entry.role === "agent" ? chosenAfter(entries, index) : undefined}
                      />
                      {/* The end of a turn: the conversation can be forked here. */}
                      {entry.forkPoint !== undefined && (
                        <ForkButton point={entry.forkPoint} disabled={!canFork} onFork={agent.fork} />
                      )}
                    </div>
                  )
                })}
                {/* No "Thinking…" while the agent waits for an answer, thinks visibly or is already writing. */}
                {running && !waitingForAnswer && !toolRunning && last?.role !== "agent" && last?.role !== "thought" && (
                  <div className="chat-enter">
                    <ThinkingIndicator label={agent.stopping ? "Stopping…" : "Thinking…"} />
                  </div>
                )}
              </div>
              {/* Sticks to the bottom of the view, just above the prompt box; takes no space (the
                  button rises out of the 0 px row: items-end). No transform on the button: its
                  pressed style moves it by 1 px and would replace one. */}
              <div className="pointer-events-none sticky bottom-3 z-10 mx-auto flex h-0 w-full max-w-3xl items-end justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  inert={!awayFromBottom}
                  onClick={goToBottom}
                  className={cn(
                    // Hidden it only fades and shrinks: moved down, it would reach past the end of
                    // the conversation and make the scrollable area taller.
                    "pointer-events-auto shrink-0 rounded-full bg-background shadow-sm transition-[opacity,scale] hover:bg-muted dark:bg-background dark:hover:bg-muted duration-150 motion-reduce:transition-none",
                    awayFromBottom ? "opacity-100" : "scale-95 opacity-0"
                  )}
                >
                  <ArrowDownIcon aria-hidden />
                  Go to bottom
                </Button>
              </div>
            </main>

            <div
              inert={panelOpen}
              className={cn(
                "pr-6 transition-opacity duration-200 motion-reduce:transition-none",
                panelOpen && "opacity-0"
              )}
            >
              <div className="mx-auto w-full max-w-3xl">
                {notifications.undecided && entries.length > 0 && (
                  <NotificationPrompt setting={notifications} />
                )}
                {/* What the current reply is doing; the workspace and the limits are in the status bar. */}
                {agent.plan.length > 0 && (
                  <div className="flex min-w-0 items-center pb-1">
                    <PlanButton plan={agent.plan} running={running} />
                  </div>
                )}
                <PromptInput
                  commands={agent.commands}
                  usage={agent.usage}
                  quota={agent.quota}
                  choices={agent.choices}
                  onChoicesChange={agent.setChoices}
                  settingsOpen={settingsOpen}
                  onSettingsOpenChange={setSettingsOpen}
                  onCompact={canCompact ? () => agent.send("/compact") : undefined}
                  queue={agent.queue}
                  onRemoveQueued={agent.removeQueued}
                  returned={agent.returned}
                  insert={promptInsert}
                  cwd={cwd}
                  takesImages={session?.images ?? false}
                  pickers={{
                    connectorName: agent.connector?.name ?? null,
                    connectorId: agent.connector?.id ?? null,
                    agentOptionId: agent.connector?.agentOption,
                    options: session?.options ?? null,
                    onOptionChange: agent.setOption,
                    connectors: agent.connectors,
                    models: agent.models,
                    onSwitchConnector: agent.switchConnector,
                    locked: !connected || running || pending,
                  }}
                  disabled={!connected}
                  running={running}
                  stopping={agent.stopping}
                  onStop={agent.stop}
                  onSubmit={agent.send}
                />
              </div>
            </div>
          </div>
          </div>
          {/* The other tabs (subagents, terminals), each in its pane, over the chat when it is in the
              same pane. */}
              {/* One per subagent tab that is shown: two panes may show two subagents. */}
              {shownPanels.map(
                (tab) =>
                  tab.kind === "subagent" && tab.subagent && agent.subagents[tab.subagent] && (
                    <div key={tab.id} {...paneBox(tab.id, "z-20 bg-background")}>
                      <SubagentPanel
                        subagent={agent.subagents[tab.subagent]}
                        links={links}
                        onAnswerPermission={agent.answerPermission}
                        onStop={agent.stopSubagent}
                      />
                    </div>
                  )
              )}
              {/* One per diff or file tab that is shown. */}
              {shownPanels.map((tab) => {
                if (tab.kind === "file" && tab.path) {
                  const file = agent.workFiles.find((f) => f.path === tab.path)
                  return (
                    <div key={tab.id} {...paneBox(tab.id, "z-20 bg-background")}>
                      <FileTab path={tab.path} exists={file?.exists ?? true} content={agent.fileContents[tab.path]} onRequest={agent.requestFile} />
                    </div>
                  )
                }
                if (tab.kind !== "diff" || !tab.diff) return null
                const source = tab.diff
                if (source.kind === "commit") {
                  return (
                    <div key={tab.id} {...paneBox(tab.id, "z-20 bg-background")}>
                      <DiffTab
                        path={source.path}
                        where={`Commit ${source.hash.slice(0, 7)}`}
                        diff={agent.fileDiffs[commitDiffKey(source.hash, source.path)]}
                        version={tab.id}
                        onRequest={() => agent.requestCommitDiff(source.hash, source.path)}
                      />
                    </div>
                  )
                }
                // A changed file of the Git view's repository: asked for again when it changes, and
                // its blocks of changes can be ticked for the next commit.
                const changed = source.repo === changesRoot ? agent.changes?.files.find((f) => f.path === source.path) : undefined
                return (
                  <div key={tab.id} {...paneBox(tab.id, "z-20 bg-background")}>
                    <DiffTab
                      path={source.path}
                      where="Changes"
                      diff={agent.fileDiffs[workingDiffKey(source.repo, source.path)]}
                      version={changed ? signatureOf(changed) : tab.id}
                      onRequest={() => agent.requestWorkingDiff(source.repo, source.path)}
                      blocks={
                        changed
                          ? (total) => blockPicker(commitSelection, setCommitSelection, changed, total, !connected || running || agent.commit.status === "committing")
                          : undefined
                      }
                    />
                  </div>
                )
              })}
              {/* One per terminal tab of every session, mounted as long as the tab is open (also
                  while another tab, another session or the other pane shows): the shell runs
                  meanwhile. Only the session on screen places its terminals. */}
              {allTerminals.map((tab) => (
                <div key={tab.id} {...paneBox(tab.id, "z-20 bg-background")}>
                  <TerminalPanel cwd={tab.cwd ?? cwd ?? ""} visible={shownAt.has(tab.id)} />
                </div>
              ))}
              {/* While a tab is dragged: where it can be dropped on the content. Near an edge of a
                  pane (within 25 % of it) a new pane opens on that side of it; elsewhere in another
                  pane, that pane takes the tab. */}
              {dragging && (
                <div
                  className="absolute inset-0 z-30"
                  onDragOver={(event) => {
                    if (!event.dataTransfer.types.includes(TAB_DRAG_TYPE)) return
                    const box = event.currentTarget.getBoundingClientRect()
                    const x = (event.clientX - box.left) / box.width
                    const y = (event.clientY - box.top) / box.height
                    const pane = panes.find(
                      (p) => x >= p.rect.left && x <= p.rect.left + p.rect.width && y >= p.rect.top && y <= p.rect.top + p.rect.height
                    )
                    let target: DropTarget | null = null
                    if (pane) {
                      // The pointer in the pane, from 0 to 1 across it.
                      const px = (x - pane.rect.left) / pane.rect.width
                      const py = (y - pane.rect.top) / pane.rect.height
                      const edges: [Side, number][] = [
                        ["left", px],
                        ["right", 1 - px],
                        ["top", py],
                        ["bottom", 1 - py],
                      ]
                      const [side, distance] = edges.reduce((a, b) => (b[1] < a[1] ? b : a))
                      target = { pane: pane.id, side: distance < 0.25 ? side : null }
                    }
                    // Nothing to do: a pane onto itself, or the only tab of a pane next to itself.
                    const from = paneOf(tabs, dragging)
                    const useless =
                      !target ||
                      (target.pane === from && (target.side === null || tabs.panes[from].tabs.length < 2))
                    setDropTarget(useless ? null : target)
                    if (useless) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = "move"
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null)
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    const id = event.dataTransfer.getData(TAB_DRAG_TYPE)
                    if (id && dropTarget) {
                      setTabsState(
                        dropTarget.side
                          ? splitTab(tabs, id, dropTarget.pane, dropTarget.side)
                          : moveTab(tabs, id, dropTarget.pane, tabs.panes[dropTarget.pane].tabs.length)
                      )
                    }
                    setDragging(null)
                    setDropTarget(null)
                  }}
                >
                  {dropTarget && (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute rounded-lg border-2 border-primary/60 bg-primary/10 transition-[left,top,width,height] duration-100"
                      style={(() => {
                        // The half of the pane a new pane would take, or the whole pane.
                        const pane = paneBoxes.get(dropTarget.pane)!
                        const side = dropTarget.side
                        const rect: Rect = {
                          left: pane.left + (side === "right" ? pane.width / 2 : 0),
                          top: pane.top + (side === "bottom" ? pane.height / 2 : 0),
                          width: side === "left" || side === "right" ? pane.width / 2 : pane.width,
                          height: side === "top" || side === "bottom" ? pane.height / 2 : pane.height,
                        }
                        return {
                          left: `calc(${pct(rect.left)} + 0.5rem)`,
                          top: `calc(${pct(rect.top)} + 0.5rem)`,
                          width: `calc(${pct(rect.width)} - 1rem)`,
                          height: `calc(${pct(rect.height)} - 1rem)`,
                        }
                      })()}
                    />
                  )}
                </div>
              )}
        </div>
      </div>
      {/* The side panel: Git, Files, Outline and Subagents, one at a time. Slides in and out like
          the sessions; its left edge is dragged to resize it. */}
      <div
        inert={!sidePanelOpen}
        style={{ width: sidePanelOpen ? sidePanelWidth : 0 }}
        className={cn(
          "relative shrink-0 overflow-hidden border-sidebar-border transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none",
          sidePanelOpen ? "border-l opacity-100 islands:border-l-0" : "opacity-0 islands:-ml-1.5",
          resizingSide && "transition-none select-none"
        )}
      >
        <div style={{ width: sidePanelWidth }} className="h-full islands:pb-1.5">
          <SidePanel
            views={sideViews}
            view={sideView}
            onView={(view) => openSideView(view)}
            onClose={() => setSidePanel((p) => ({ ...p, open: false }))}
          >
            {sideView === "git" &&
              (agent.changes ? (
                      <ChangesPanel
                        // A new form after each commit: its message and ticks are used up.
                        key={`${agent.changesRepo}-${agent.commit.count}-${agent.stashResult.count}`}
                        changes={agent.changes}
                        touched={agent.touched}
                        commit={agent.commit}
                        locked={!connected || running}
                        selection={commitSelection}
                        onSelection={setCommitSelection}
                        onOpenFile={(path, keep) => changesRoot && openDiff({ kind: "working", repo: changesRoot, path }, keep)}
                        shown={shownWorking}
                        discard={agent.discard}
                        onDiscard={agent.discardFiles}
                        onDiscardClear={agent.clearDiscard}
                        sync={{
                          info: agent.gitSync,
                          result: agent.syncResult,
                          disabled: !connected || running,
                          onSync: agent.sync,
                          onClear: agent.clearSync,
                        }}
                        writtenMessage={writtenMessage}
                        writeState={writeState}
                        onWriteMessage={writeCommitMessage}
                        onCommit={commitFiles}
                        onCommitEdit={agent.clearCommit}
                        stashing={agent.stashResult.status === "working"}
                        onStash={agent.stashFiles}
                        stash={{
                          stashes: agent.stashes,
                          result: agent.stashResult,
                          files: agent.commitFilesInfo,
                          onRequestStashes: agent.requestStashes,
                          onRequestCommit: agent.requestCommit,
                          onOpenFile: (hash, path, keep) => openDiff({ kind: "commit", hash, path }, keep),
                          shown: shownCommit,
                          onAction: agent.stashAction,
                          onClearResult: agent.clearStashResult,
                        }}
                        history={{
                          log: agent.log,
                          files: agent.commitFilesInfo,
                          branch: agent.gitBranch,
                          onRequestLog: agent.requestLog,
                          onRequestCommit: agent.requestCommit,
                          onOpenFile: (hash, path, keep) => openDiff({ kind: "commit", hash, path }, keep),
                          shown: shownCommit,
                        }}
                        repo={
                          agent.repos.length > 1 ? (
                            <RepoSelect repos={agent.repos} selected={agent.selectedRepo} onSelect={agent.selectRepo} />
                          ) : null
                        }
                      />
              ) : (
                <p className="p-3 text-xs text-muted-foreground">No git repository in this folder.</p>
              ))}
            {sideView === "files" && (
                    <FilesPanel
                      // Another project: the tree starts over.
                      key={cwd ?? ""}
                      roots={treeRoots}
                      listings={agent.dirListings}
                      onList={agent.requestDir}
                      files={agent.workFiles}
                      repos={agent.repos}
                      cwd={cwd}
                      onOpen={openFile}
                      shown={shownFile}
                      onMention={(text) => setPromptInsert((prev) => ({ text, count: (prev?.count ?? 0) + 1 }))}
                    />
                )}
            {sideView === "outline" && <OutlinePanel nav={nav} />}
            {sideView === "subagent" && (
              <SubagentList subagents={subagentList} selected={links.selected} onOpen={openSubagent} />
            )}
          </SidePanel>
        </div>
        {/* Its left edge: dragged, it resizes the panel. */}
        {sidePanelOpen && (
          <div
            role="separator"
            aria-label="Resize the side panel"
            aria-orientation="vertical"
            tabIndex={0}
            onPointerDown={(event) => {
              event.preventDefault()
              event.currentTarget.setPointerCapture(event.pointerId)
              setResizingSide(true)
            }}
            onPointerMove={(event) => {
              if (resizingSide) setSidePanelWidth(clampSideWidth(window.innerWidth - event.clientX))
            }}
            onPointerUp={() => {
              setResizingSide(false)
              localStorage.setItem(SIDE_WIDTH_KEY, String(sidePanelWidth))
            }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
              event.preventDefault()
              const next = clampSideWidth(sidePanelWidth + (event.key === "ArrowLeft" ? 20 : -20))
              setSidePanelWidth(next)
              localStorage.setItem(SIDE_WIDTH_KEY, String(next))
            }}
            className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize outline-none hover:bg-primary/40 focus-visible:bg-primary/60"
          />
        )}
      </div>
      <SearchPalette
        open={searchOpen}
        onOpenChange={setSearchOpen}
        sessions={agent.sessions}
        connected={connected}
        running={running}
        cwd={cwd}
        gitBranch={agent.gitBranch}
        gitBranches={agent.gitBranches}
        gitRemoteBranches={agent.gitRemoteBranches}
        onOpenSession={agent.openSession}
        onSetCwd={setCwd}
        onSwitchBranch={agent.switchBranch}
        onOpenSettings={(tab) => {
          setAppSettingsTab(tab)
          setAppSettingsOpen(true)
        }}
      />
    </div>
    <StatusBar
      left={
        <>
          {!isNew && projectPicker("status")}
          {/* The folder's own repository only: elsewhere a branch would belong to another folder. */}
          {agent.gitBranch && agent.folderRepo !== null && agent.selectedRepo === agent.folderRepo && (
            <BranchPicker
              branch={agent.gitBranch}
              branches={agent.gitBranches}
              remoteBranches={agent.gitRemoteBranches}
              disabled={!connected || running}
              onSwitch={agent.switchBranch}
              create={agent.branchCreate}
              onCreate={agent.createBranch}
              onCreateEdit={agent.clearBranchCreate}
            />
          )}
          {hasRepo && (
            <RepoChip repos={agent.repos} open={sidePanelOpen && sideView === "git"} onToggle={() => togglePanel("git")} />
          )}
        </>
      }
      right={
        <>
          {/* This conversation's context window, then the account's plan limit at the edge. The
              agent's icon goes with the limit, or with the context when there is no limit (Kiro). */}
          {!highestLimit(agent.quota) && agentMark}
          <ContextStatus usage={agent.usage} onOpen={() => setSettingsOpen(true)} />
          {highestLimit(agent.quota) && agentMark}
          <QuotaStatus pools={agent.quota} />
        </>
      }
    />
    </div>
    </FolderContext>
    </AutoApproveContext>
  )
}

/** The answer picked in a choices card for the reply at `index`: the next message, if it is one. */
function chosenAfter(entries: Entry[], index: number) {
  const next = entries.slice(index + 1).find((entry) => entry.role === "user")
  return next?.role === "user" && next.choice ? next.text : undefined
}


export default App
