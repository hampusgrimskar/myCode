import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowDownIcon, PanelLeftIcon } from "lucide-react"

import { AgentChoice } from "@/components/agent-choice"
import { AppSettings, type SettingsTab } from "@/components/app-settings"
import { SearchPalette } from "@/components/search-palette"
import { ChatEntry, type SubagentLinks } from "@/components/chat-entry"
import { OutlinePanel, PinnedPrompt, useConversationNav } from "@/components/conversation-nav"
import { BranchPicker } from "@/components/branch-picker"
import { ChangesPanel, type GitTab } from "@/components/changes-panel"
import { FolderContext } from "@/components/image-thumb"
import { AutoApproveContext } from "@/lib/auto-approve"
import { DirectoryPicker } from "@/components/directory-picker"
import { ForkButton } from "@/components/fork-button"
import { Logo } from "@/components/logo"
import { NotificationPrompt } from "@/components/notification-controls"
import { PlanButton } from "@/components/plan-panel"
import { ContextStatus, QuotaStatus, StatusBar } from "@/components/status-bar"
import { AgentIcon } from "@/components/agent-icon"
import { highestLimit } from "@/lib/quota"
import { PromptInput } from "@/components/prompt-input"
import { RepoChip, RepoSelect } from "@/components/repo-chip"
import { FilesChip, FilesPanel } from "@/components/files-panel"
import { RightBar, type RightPanel } from "@/components/right-bar"
import { TabBar, type TabItem } from "@/components/tab-bar"
import { subagentTitle } from "@/components/subagent-card"
import { closeTab, openTab, panelTab, showTab, subagentTab, terminalTab, type Tab, type TabsState } from "@/lib/tabs"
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
} from "@/lib/agent"
import { useNotifications, useNotificationSetting } from "@/lib/notifications"
import { commitMessagePrompt, extractCommitMessage } from "@/lib/commit-message"
import { groupToolCalls, type GroupEntry } from "@/lib/tool-groups"
import { useSetting } from "@/lib/settings"
import { cn } from "@/lib/utils"
import { actionForEvent, hasCommandModifier, isEditableTarget, useKeybinds } from "@/lib/keybinds"

/** How far from the end of the conversation (px) the "Go to bottom" button shows. */
const GO_TO_BOTTOM_DISTANCE = 200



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
    ? agent.sessions.find((s) => s.id === session.sessionId && s.connectorId === session.connectorId)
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
  // While an agent starts (pending) the folder, the sessions and git stay usable: the server
  // calls the start off when something else is chosen. Only a running reply locks them.
  const folderPicker = (variant: "status" | "outline") => (
    <DirectoryPicker
      cwd={cwd}
      disabled={!connected || running}
      onChange={setCwd}
      variant={variant}
      className={variant === "outline" ? "w-full" : undefined}
    />
  )
  // Open by default on wide windows only.
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia("(min-width: 1024px)").matches)
  // The tabs (lib/tabs.ts): each one takes the whole view, chat and prompt included, and the
  // Chat tab brings the conversation back. Other tabs are per conversation; terminals belong to
  // the window: they stay, with their shells, when another conversation is opened.
  const [tabsState, setTabsState] = useState<TabsState | null>(null)
  const hasRepo = Boolean(agent.changes) || agent.repos.length > 0
  const filesWritten = agent.workFiles.filter((f) => f.written).length
  // The newest subagent: the right bar's button opens it.
  const newestSubagent = subagentList.at(-1)
  const hasPrompts = entries.some((entry) => entry.role === "user" && !entry.choice)
  const shownItems = useMemo(() => groupToolCalls(entries), [entries])
  // The last entry that is neither a tool call nor a thought: a run of tool calls after it is
  // still going while the reply runs, and folds once the agent writes after it (ToolGroup).
  const lastText = entries.findLastIndex((entry) => entry.role !== "tool" && entry.role !== "thought")
  // Entries from this index on arrived while the conversation was on screen: they rise and fade in
  // (.chat-enter). A replayed history does not (null while it replays).
  const [live, setLive] = useState({ conversation: agent.conversation, from: agent.opening ? null : 0 })
  if (live.conversation !== agent.conversation || (live.from === null) !== agent.opening) {
    setLive({ conversation: agent.conversation, from: agent.opening ? null : entries.length })
  }
  // The Git panel's tab.
  const [gitTab, setGitTab] = useState<GitTab>("changes")
  const changedCount = agent.repos.reduce((sum, repo) => sum + repo.files, 0)
  // "Mention" in the Files panel: text for the prompt box.
  const [promptInsert, setPromptInsert] = useState<{ text: string; count: number } | undefined>(undefined)
  // The tabs of this conversation as the user left them; a new one starts on the chat, with the
  // window's terminals.
  const tabs: TabsState =
    tabsState?.conversation === agent.conversation
      ? tabsState
      : {
          conversation: agent.conversation,
          tabs: tabsState?.tabs.filter((tab) => tab.kind === "terminal") ?? [],
          active: null,
        }
  // The git tab needs a repository, the files tab files, a subagent tab its subagent, the outline
  // prompts.
  const tabAvailable = (tab: Tab) =>
    tab.kind === "git"
      ? hasRepo
      : tab.kind === "files"
        ? agent.workFiles.length > 0
        : tab.kind === "outline"
          ? hasPrompts
          : tab.kind === "subagent"
            ? Boolean(tab.subagent && agent.subagents[tab.subagent])
            : true
  const shownTabs = tabs.tabs.filter(tabAvailable)
  const activeTab = shownTabs.find((tab) => tab.id === tabs.active) ?? null
  const activePanel = activeTab?.kind ?? null
  const panelOpen = activeTab !== null
  const tabItems: TabItem[] = shownTabs.map((tab) => {
    const subagent = tab.subagent ? agent.subagents[tab.subagent] : undefined
    const terminalIndex = shownTabs.filter((t) => t.kind === "terminal").indexOf(tab)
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
    return { id: tab.id, kind: tab.kind, label, working: subagent ? isSubagentActive(subagent) : false }
  })
  // The tab last shown stays in place while the pane slides out.
  const [shownTab, setShownTab] = useState(activeTab)
  if (activeTab && activeTab.id !== shownTab?.id) setShownTab(activeTab)
  // A terminal is started when its tab opens and kept (its shell runs while it is hidden).
  const terminalCount = useRef(0)
  const newTerminal = () => {
    terminalCount.current += 1
    setTabsState(openTab(tabs, terminalTab(terminalCount.current)))
  }
  // A right bar button or shortcut: shows its tab (opening it if needed); pressed again it closes
  // it (a terminal only hides: its shell keeps running).
  const togglePanel = (panel: RightPanel) => {
    if (activePanel !== panel && panel === "git") {
      agent.refreshChanges()
      // New clones under the folder show up too.
      agent.refreshRepos()
    }
    if (panel === "terminal") {
      if (activeTab?.kind === "terminal") return setTabsState(showTab(tabs, null))
      const last = tabs.tabs.findLast((tab) => tab.kind === "terminal")
      return last ? setTabsState(showTab(tabs, last.id)) : newTerminal()
    }
    if (activeTab?.kind === panel) return setTabsState(closeTab(tabs, activeTab.id, "none"))
    if (panel === "subagent") {
      // The subagent tab opened last, else the newest subagent.
      const open = shownTabs.findLast((tab) => tab.kind === "subagent")
      const tab = open ?? (newestSubagent ? subagentTab(newestSubagent.id) : null)
      if (tab) setTabsState(openTab(tabs, tab))
      return
    }
    setTabsState(openTab(tabs, panelTab(panel)))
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
    const available =
      action === "terminal" ||
      (action === "git" && hasRepo) ||
      (action === "files" && agent.workFiles.length > 0) ||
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
    selected: activeTab?.kind === "subagent" ? (activeTab.subagent ?? null) : null,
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
  useEffect(() => {
    const el = conversationRef.current
    if (el && atBottomRef.current) followEnd(el, glideRef.current, opening, () => atBottomRef.current)
  }, [entries, agent.subagents, running, opening])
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
        followEnd(el, glideRef.current, false, () => atBottomRef.current)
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
        <div className="flex h-10 shrink-0 items-center gap-1 px-2 pt-1.5 pb-0.5 islands:px-1.5 islands:py-0">
          {!sidebarOpen && sessionsToggle}
          <TabBar
            className="min-w-0 flex-1"
            chat={{
              // The open session's name and agent; a double click renames it.
              title: saved?.title || "New session",
              connectorId: saved?.connectorId ?? agent.connector?.id ?? null,
              onRename: saved ? (title) => agent.renameSession(saved.connectorId, saved.id, title) : undefined,
            }}
            tabs={tabItems}
            active={activeTab?.id ?? null}
            chatShown={!panelOpen}
            onSelect={(id) => setTabsState(showTab(tabs, id))}
            onClose={(id) => setTabsState(closeTab(tabs, id, "neighbor"))}
            onNewTerminal={newTerminal}
          />
        </div>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {/* The chat: scrolls anywhere in the island, the scrollbar at its edge; its content and
              the prompt stay a centred column. min-w-0: may shrink below its widest line. */}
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

            <main
              ref={conversationRef}
              onScroll={(event) => {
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
                panelOpen && "opacity-0"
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
                    folderPicker={folderPicker("outline")}
                  />
                </div>
              )}
              <div ref={contentRef} className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 [&>*]:[content-visibility:auto] [&>*]:[contain-intrinsic-size:auto_80px]">
                {/* Tool calls in a row show as one collapsed row (lib/tool-groups.ts). */}
                {shownItems.map((item) => {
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
          {/* The open tab (Git, Files, Outline, a subagent, a terminal): the whole island below the
              tabs, over the chat and its prompt, which come back with the Chat tab. */}
          <div
            inert={!panelOpen}
            className={cn(
              "absolute inset-0 z-20 bg-background transition-opacity duration-200 ease-out motion-reduce:transition-none",
              !panelOpen && "pointer-events-none opacity-0"
            )}
          >
            <div className="h-full w-full">
              <div className={cn("h-full", shownTab?.kind !== "git" && "hidden")}>
              {agent.changes && (
                <ChangesPanel
                  tab={gitTab}
                  onTab={setGitTab}
                  // A new form after each commit: its message and ticks are used up.
                  key={`${agent.changesRepo}-${agent.commit.count}-${agent.stashResult.count}`}
                  changes={agent.changes}
                  touched={agent.touched}
                  diff={agent.diff}
                  commit={agent.commit}
                  locked={!connected || running}
                  onRequestDiff={agent.requestDiff}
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
                    diff: agent.commitDiff,
                    onRequestStashes: agent.requestStashes,
                    onRequestCommit: agent.requestCommit,
                    onRequestDiff: agent.requestCommitDiff,
                    onAction: agent.stashAction,
                    onClearResult: agent.clearStashResult,
                  }}
                  history={{
                    log: agent.log,
                    files: agent.commitFilesInfo,
                    diff: agent.commitDiff,
                    branch: agent.gitBranch,
                    onRequestLog: agent.requestLog,
                    onRequestCommit: agent.requestCommit,
                    onRequestDiff: agent.requestCommitDiff,
                  }}
                  repo={
                    agent.repos.length > 1 ? (
                      <RepoSelect repos={agent.repos} selected={agent.selectedRepo} onSelect={agent.selectRepo} />
                    ) : null
                  }
                />
              )}
              </div>
              {shownTab?.kind === "files" && (
                <FilesPanel
                  files={agent.workFiles}
                  cwd={cwd}
                  entries={entries}
                  subagents={agent.subagents}
                  running={running}
                  seen={agent.seenChanges}
                  contents={agent.fileContents}
                  onRequestFile={agent.requestFile}
                  onPin={agent.pinFile}
                  pinResult={agent.pinResult}
                  onMention={(text) => setPromptInsert((prev) => ({ text, count: (prev?.count ?? 0) + 1 }))}
                />
              )}
              {shownTab?.kind === "outline" && (
                <OutlinePanel nav={nav} />
              )}
              {shownTab?.kind === "subagent" && shownTab.subagent && agent.subagents[shownTab.subagent] && (
                <SubagentPanel
                  subagent={agent.subagents[shownTab.subagent]}
                  links={links}
                  onAnswerPermission={agent.answerPermission}
                  onStop={agent.stopSubagent}
                />
              )}
              {/* One per terminal tab, mounted as long as the tab is open (also when another tab
                  or another conversation is shown): the shell runs meanwhile. */}
              {tabs.tabs.map(
                (tab) =>
                  tab.kind === "terminal" && (
                    <div key={tab.id} className={cn("h-full", activeTab?.id !== tab.id && "hidden")}>
                      <TerminalPanel
                        cwd={cwd ?? ""}
                        visible={activeTab?.id === tab.id}
                      />
                    </div>
                  )
              )}
            </div>
          </div>
        </div>
      </div>
      <RightBar
        active={activePanel}
        hasGit={hasRepo}
        changed={changedCount}
        filesWritten={filesWritten}
        files={agent.workFiles.length}
        subagents={subagentList.length}
        subagentsWorking={subagentList.filter(isSubagentActive).length}
        outline={hasPrompts}
        onToggle={togglePanel}
      />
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
          {!isNew && folderPicker("status")}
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
            <RepoChip repos={agent.repos} open={activePanel === "git"} onToggle={() => togglePanel("git")} />
          )}
          {filesWritten > 0 && (
            <FilesChip files={agent.workFiles} open={activePanel === "files"} onToggle={() => togglePanel("files")} />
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
