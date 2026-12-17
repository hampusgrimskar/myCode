import { BotIcon, FilesIcon, GitBranchIcon, MessageSquareIcon, PlusIcon, SquareTerminalIcon, TableOfContentsIcon, XIcon } from "lucide-react"
import { useState, type KeyboardEvent } from "react"

import { AgentIcon } from "@/components/agent-icon"
import { Input } from "@/components/ui/input"

import type { RightPanel } from "@/components/right-bar"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

/** What a tab shows in the bar. */
export interface TabItem {
  id: string
  kind: RightPanel
  label: string
  /** A subagent that is still working: a spinner instead of its icon. */
  working?: boolean
}

const ICONS = {
  git: GitBranchIcon,
  files: FilesIcon,
  outline: TableOfContentsIcon,
  subagent: BotIcon,
  terminal: SquareTerminalIcon,
} satisfies Record<RightPanel, typeof BotIcon>

interface TabBarProps {
  /** The chat tab: the open session's name and agent; `onRename` once the session is saved. */
  chat: { title: string; connectorId: string | null; onRename?: (title: string) => void }
  tabs: TabItem[]
  /** The tab shown in the pane; null: only the chat. */
  active: string | null
  /** The chat is on screen: alone, or beside the pane. Not while the pane takes its place. */
  chatShown: boolean
  /** Show a tab, or only the chat (null). */
  onSelect: (id: string | null) => void
  onClose: (id: string) => void
  onNewTerminal: () => void
  className?: string
}

const tabClass = (selected: boolean) =>
  cn(
    // Islands, like IntelliJ's: the selected tab is a rounded box with a tinted border and fill.
    "flex h-7 min-w-0 items-center gap-1.5 rounded-lg border text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
    selected
      ? "border-primary/50 bg-primary/10 text-foreground"
      : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
  )

/**
 * The tabs in the header: the chat (the open session's name; a double click renames it) is pinned
 * in front, then one tab per open panel, subagent and terminal. A tab shows in the pane (beside the chat where it fits, else in
 * its place); the chat tab shows only the chat. Every tab that is on screen is highlighted: beside the
 * pane the chat is too. Left / Right move between the tabs.
 */
export function TabBar({ chat, tabs, active, chatShown, onSelect, onClose, onNewTerminal, className }: TabBarProps) {
  // The new name while the chat tab is being renamed.
  const [name, setName] = useState<string | null>(null)
  const save = () => {
    if (name !== null && name.trim() && name.trim() !== chat.title) chat.onRename?.(name.trim())
    setName(null)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (index === -1) return
    event.preventDefault()
    const next = buttons[(index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length]
    next.focus()
    next.click()
  }
  return (
    <div
      role="tablist"
      aria-label="Chat and open tabs"
      onKeyDown={onKeyDown}
      className={cn("flex h-8 shrink-0 items-center gap-1 overflow-x-auto", className)}
    >
      {name !== null ? (
        <Input
          autoFocus
          aria-label="Session name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Enter") save()
            if (event.key === "Escape") setName(null)
          }}
          className="h-7 w-64 shrink-0"
        />
      ) : (
        <button
          type="button"
          role="tab"
          aria-selected={chatShown}
          tabIndex={active === null ? 0 : -1}
          title={chat.onRename ? `${chat.title}. Double-click to rename` : chat.title}
          onClick={() => onSelect(null)}
          onDoubleClick={chat.onRename && (() => setName(chat.title))}
          className={cn(tabClass(chatShown), "max-w-72 min-w-0 shrink-0 px-2 font-medium")}
        >
          {chat.connectorId ? (
            <AgentIcon connectorId={chat.connectorId} className="size-3.5 shrink-0" />
          ) : (
            <MessageSquareIcon className="size-3.5 shrink-0" aria-hidden />
          )}
          <span className="truncate">{chat.title}</span>
        </button>
      )}
      {tabs.map((tab) => {
        const selected = tab.id === active
        const Icon = ICONS[tab.kind]
        return (
          <div
            key={tab.id}
            // A middle click closes a tab, as in a browser.
            onAuxClick={(event) => {
              if (event.button === 1) onClose(tab.id)
            }}
            className={cn(tabClass(selected), "group max-w-48 shrink-0 pr-1 pl-2")}
          >
            <button
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelect(tab.id)}
              className="flex min-w-0 items-center gap-1.5 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {tab.working ? (
                <Spinner className="size-3.5 shrink-0 motion-reduce:animate-none" aria-hidden />
              ) : (
                <Icon className="size-3.5 shrink-0" aria-hidden />
              )}
              <span className="truncate">{tab.label}</span>
            </button>
            <button
              type="button"
              aria-label={`Close ${tab.label}`}
              title={tab.kind === "terminal" ? "Close (ends the shell)" : "Close"}
              onClick={() => onClose(tab.id)}
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded outline-none hover:bg-foreground/10 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50",
                selected ? "opacity-70" : "opacity-0 group-hover:opacity-70"
              )}
            >
              <XIcon className="size-3.5" aria-hidden />
            </button>
          </div>
        )
      })}
      <button
        type="button"
        aria-label="New terminal"
        title="New terminal"
        onClick={onNewTerminal}
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <PlusIcon className="size-4" aria-hidden />
      </button>
    </div>
  )
}
