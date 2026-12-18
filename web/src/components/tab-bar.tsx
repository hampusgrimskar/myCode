import { BotIcon, FileDiffIcon, FilesIcon, FileTextIcon, GitBranchIcon, MessageSquareIcon, PlusIcon, SquareTerminalIcon, TableOfContentsIcon, XIcon } from "lucide-react"
import { useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from "react"

import { AgentIcon } from "@/components/agent-icon"
import { Input } from "@/components/ui/input"

import type { TabKind } from "@/lib/tabs"
import { Spinner } from "@/components/ui/spinner"
import { CHAT } from "@/lib/tabs"
import { cn } from "@/lib/utils"

/** What a tab shows in the bar. */
export interface TabItem {
  id: string
  kind: TabKind
  label: string
  /** A subagent that is still working: a spinner instead of its icon. */
  working?: boolean
  /** The tooltip (a diff's or file's path). */
  title?: string
  /** The preview tab (lib/tabs.ts): in italics; a double click keeps it. */
  preview?: boolean
}

/** The type of a dragged tab's data (its id) in a drag and drop. */
export const TAB_DRAG_TYPE = "application/x-tango-tab"

const ICONS = {
  git: GitBranchIcon,
  files: FilesIcon,
  outline: TableOfContentsIcon,
  subagent: BotIcon,
  terminal: SquareTerminalIcon,
  diff: FileDiffIcon,
  file: FileTextIcon,
} satisfies Record<TabKind, typeof BotIcon>

interface TabBarProps {
  /** The chat tab: the open session's name and agent; `onRename` once the session is saved. */
  chat: { title: string; connectorId: string | null; onRename?: (title: string) => void }
  /** The tabs of this pane in order; CHAT stands for the chat tab. */
  ids: string[]
  /** The other tabs by id. */
  items: Map<string, TabItem>
  /** The tab this pane shows. */
  active: string
  onSelect: (id: string) => void
  onClose: (id: string) => void
  /** A double click on the preview tab: it stays. */
  onKeep?: (id: string) => void
  onNewTerminal: () => void
  /** A tab is dragged (null: the drag ended). */
  onDrag: (id: string | null) => void
  /** A dragged tab was dropped on this bar, before the tab at `index` (ids.length: at the end). */
  onDrop: (id: string, index: number) => void
  /** Shown before the tabs (the sessions toggle). */
  leading?: ReactNode
  /** Shown after them, at the bar's right end (the side panel's toggle). */
  trailing?: ReactNode
  className?: string
  style?: CSSProperties
}

const tabClass = (selected: boolean) =>
  cn(
    // Islands, like IntelliJ's: the selected tab is a rounded box with a tinted border and fill.
    "flex h-7 min-w-0 items-center gap-1.5 rounded-lg border text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
    selected
      ? "border-primary/50 bg-primary/10 text-foreground"
      : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
  )

/** True if the drag carries a tab. */
const carriesTab = (event: DragEvent) => event.dataTransfer.types.includes(TAB_DRAG_TYPE)

/**
 * The tabs of one pane: the chat (the open session's name; a double click renames it) and one tab
 * per open panel, subagent and terminal in this pane. A tab can be dragged to another place in a
 * bar, or onto the content (App.tsx) to show it beside the other tabs. Left / Right move between
 * the tabs.
 */
export function TabBar({ chat, ids, items, active, onSelect, onClose, onKeep, onNewTerminal, onDrag, onDrop, leading, trailing, className, style }: TabBarProps) {
  // The new name while the chat tab is being renamed.
  const [name, setName] = useState<string | null>(null)
  // Where a dragged tab would go: before the tab at this index; and the x of the line showing it.
  const [dropAt, setDropAt] = useState<{ index: number; x: number } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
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
  // The tab a drop lands before: the first whose middle is right of the pointer.
  const dropIndex = (event: DragEvent<HTMLDivElement>) => {
    const list = listRef.current
    if (!list) return null
    const box = list.getBoundingClientRect()
    const tabs = [...list.querySelectorAll<HTMLElement>("[data-tab-id]")].map((el) => el.getBoundingClientRect())
    let index = tabs.findIndex((rect) => event.clientX < rect.left + rect.width / 2)
    if (index === -1) index = tabs.length
    const edge = index < tabs.length ? tabs[index].left - 3 : (tabs.at(-1)?.right ?? box.left) + 1
    return { index, x: edge - box.left + list.scrollLeft }
  }
  const dragProps = (id: string) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(TAB_DRAG_TYPE, id)
      event.dataTransfer.effectAllowed = "move"
      // After the drag has started: changing the page in dragstart itself can cancel it.
      setTimeout(() => onDrag(id))
    },
    onDragEnd: () => onDrag(null),
  })
  return (
    <div style={style} className={cn("flex h-8 min-w-0 shrink-0 items-center gap-1", className)}>
      {leading}
      <div
        ref={listRef}
        role="tablist"
        aria-label="Tabs"
        onKeyDown={onKeyDown}
        onDragOver={(event) => {
          if (!carriesTab(event)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = "move"
          setDropAt(dropIndex(event))
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropAt(null)
        }}
        onDrop={(event) => {
          const id = event.dataTransfer.getData(TAB_DRAG_TYPE)
          const at = dropIndex(event)
          setDropAt(null)
          if (!id || !at) return
          event.preventDefault()
          onDrop(id, at.index)
        }}
        className="relative flex h-8 min-w-0 flex-1 items-center gap-1 overflow-x-auto"
      >
        {ids.map((id) => {
          const selected = id === active
          if (id === CHAT) {
            return name !== null ? (
              <Input
                key={id}
                data-tab-id={id}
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
                key={id}
                data-tab-id={id}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                title={chat.onRename ? `${chat.title}. Double-click to rename` : chat.title}
                onClick={() => onSelect(id)}
                onDoubleClick={chat.onRename && (() => setName(chat.title))}
                {...dragProps(id)}
                className={cn(tabClass(selected), "max-w-72 min-w-0 shrink-0 px-2 font-medium")}
              >
                {chat.connectorId ? (
                  <AgentIcon connectorId={chat.connectorId} className="size-3.5 shrink-0" />
                ) : (
                  <MessageSquareIcon className="size-3.5 shrink-0" aria-hidden />
                )}
                <span className="truncate">{chat.title}</span>
              </button>
            )
          }
          const tab = items.get(id)
          if (!tab) return null
          const Icon = ICONS[tab.kind]
          return (
            <div
              key={id}
              data-tab-id={id}
              // A middle click closes a tab, as in a browser.
              onAuxClick={(event) => {
                if (event.button === 1) onClose(id)
              }}
              {...dragProps(id)}
              className={cn(tabClass(selected), "group max-w-48 shrink-0 pr-1 pl-2")}
            >
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                title={tab.title}
                onClick={() => onSelect(id)}
                onDoubleClick={tab.preview ? () => onKeep?.(id) : undefined}
                className="flex min-w-0 items-center gap-1.5 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {tab.working ? (
                  <Spinner className="size-3.5 shrink-0 motion-reduce:animate-none" aria-hidden />
                ) : (
                  <Icon className="size-3.5 shrink-0" aria-hidden />
                )}
                <span className={cn("truncate", tab.preview && "italic")}>{tab.label}</span>
              </button>
              <button
                type="button"
                aria-label={`Close ${tab.label}`}
                title={tab.kind === "terminal" ? "Close (ends the shell)" : "Close"}
                onClick={() => onClose(id)}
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
        {/* Where the dragged tab would go. */}
        {dropAt && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1 bottom-1 w-0.5 rounded-full bg-primary"
            style={{ left: dropAt.x }}
          />
        )}
      </div>
      {trailing}
    </div>
  )
}
