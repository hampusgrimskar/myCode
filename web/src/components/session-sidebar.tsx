import { FolderIcon, PlusIcon } from "lucide-react"

import { AgentIcon } from "@/components/agent-icon"
import { ThemeSwitch } from "@/components/theme-switch"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { ConnectorInfo, SavedSession } from "@/lib/agent"
import { cn } from "@/lib/utils"

interface SessionSidebarProps {
  sessions: SavedSession[]
  /** For the agent's name next to each session. */
  connectors: ConnectorInfo[]
  /** The open session, highlighted. */
  current: { connectorId: string; sessionId: string } | null
  /** The current folder; its sessions come first. */
  cwd: string | null
  /** True without a connection to the server. */
  disabled: boolean
  onNew: () => void
  onOpen: (connectorId: string, sessionId: string) => void
}

/** The last part of a path ("/a/b/" → "b"). */
function folderName(path: string) {
  return path.replace(/\/+$/, "").split("/").pop() || path
}

/**
 * The sessions started in MyCode, of all agents and folders, grouped by folder: the current folder first, then
 * the folder with the newest session; newest first within each.
 */
export function SessionSidebar({
  sessions,
  connectors,
  current,
  cwd,
  disabled,
  onNew,
  onOpen,
}: SessionSidebarProps) {
  const groups = new Map<string, SavedSession[]>()
  if (cwd && sessions.some((s) => s.cwd === cwd)) groups.set(cwd, [])
  const sorted = [...sessions].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  )
  for (const session of sorted) {
    groups.set(session.cwd, [...(groups.get(session.cwd) ?? []), session])
  }

  return (
    <nav
      aria-label="Sessions"
      className="flex h-full w-60 shrink-0 flex-col gap-3 pr-1"
    >
      {/* The list scrolls; the theme switch below it stays at the bottom. */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        <Button
          variant="outline"
          size="sm"
          className="justify-start"
          disabled={disabled}
          onClick={onNew}
        >
          <PlusIcon />
          New session
        </Button>
        {sessions.length === 0 && (
          <p className="px-2 text-xs text-muted-foreground">
            No saved sessions.
          </p>
        )}
        {[...groups].map(([folder, items]) => (
          <section key={folder} className="flex flex-col gap-0.5">
            <h2
              title={folder}
              className="flex min-w-0 items-center gap-1.5 px-2 pb-1 text-xs text-muted-foreground"
            >
              <FolderIcon className="size-3.5 shrink-0" />
              <span className="truncate">{folderName(folder)}</span>
            </h2>
            <ul className="flex flex-col gap-0.5">
              {items.map((session) => {
                const title = session.title || "New session"
                const agentName =
                  connectors.find((c) => c.id === session.connectorId)?.name ??
                  session.connectorId
                const isCurrent =
                  session.id === current?.sessionId &&
                  session.connectorId === current.connectorId
                return (
                  <li key={`${session.connectorId}/${session.id}`}>
                    <button
                      type="button"
                      title={`${title} (${agentName})`}
                      aria-current={isCurrent ? "true" : undefined}
                      disabled={disabled}
                      onClick={() => onOpen(session.connectorId, session.id)}
                      className={cn(
                        "flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
                        isCurrent && "bg-sidebar-accent"
                      )}
                    >
                      <AgentIcon
                        connectorId={session.connectorId}
                        className="size-3.5 shrink-0"
                      />
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate",
                          isCurrent && "font-medium"
                        )}
                      >
                        {title}
                      </span>
                      <span className="sr-only">({agentName})</span>
                      {session.state === "running" && (
                        <span title="Working" className="shrink-0">
                          <Spinner
                            className="size-3.5 text-muted-foreground motion-reduce:animate-none"
                            aria-hidden
                          />
                          <span className="sr-only">(working)</span>
                        </span>
                      )}
                      {session.state === "waiting" && (
                        <span
                          title="Waiting for your answer"
                          className="size-2 shrink-0 rounded-full bg-amber-500"
                        >
                          <span className="sr-only">
                            (waiting for your answer)
                          </span>
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      <ThemeSwitch />
    </nav>
  )
}
