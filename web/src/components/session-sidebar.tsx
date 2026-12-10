import { PlusIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { SavedSession } from "@/lib/agent"
import { cn } from "@/lib/utils"

interface SessionSidebarProps {
  sessions: SavedSession[]
  /** The open session, highlighted. */
  currentId: string | null
  /** True while a reply runs or a session starts: switching is not possible then. */
  disabled: boolean
  onNew: () => void
  onOpen: (sessionId: string) => void
}

const DAY_MS = 24 * 60 * 60 * 1000

/** "Today", "Yesterday", "Previous 7 days" or "Older", by local calendar day. */
function groupOf(updatedAt: string | null, today: number) {
  const time = updatedAt ? new Date(updatedAt).getTime() : Number.NaN
  if (Number.isNaN(time)) return "Older"
  if (time >= today) return "Today"
  if (time >= today - DAY_MS) return "Yesterday"
  if (time >= today - 6 * DAY_MS) return "Previous 7 days"
  return "Older"
}

/** The agent's saved sessions in the current folder, newest first, grouped by day. */
export function SessionSidebar({
  sessions,
  currentId,
  disabled,
  onNew,
  onOpen,
}: SessionSidebarProps) {
  const today = new Date().setHours(0, 0, 0, 0)
  const groups = new Map<string, SavedSession[]>()
  const sorted = [...sessions].sort((a, b) =>
    (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")
  )
  for (const session of sorted) {
    const group = groupOf(session.updatedAt, today)
    groups.set(group, [...(groups.get(group) ?? []), session])
  }

  return (
    <nav
      aria-label="Sessions"
      className="flex h-full w-60 shrink-0 flex-col gap-4 overflow-y-auto pr-1"
    >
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
          No saved sessions in this folder.
        </p>
      )}
      {[...groups].map(([label, items]) => (
        <section key={label} className="flex flex-col gap-0.5">
          <h2 className="px-2 pb-1 text-xs text-muted-foreground">{label}</h2>
          <ul className="flex flex-col gap-0.5">
            {items.map((session) => {
              const title = session.title || "New session"
              const current = session.id === currentId
              return (
                <li key={session.id}>
                  <button
                    type="button"
                    title={title}
                    aria-current={current ? "true" : undefined}
                    disabled={disabled}
                    onClick={() => onOpen(session.id)}
                    className={cn(
                      "w-full truncate rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
                      current && "bg-muted font-medium"
                    )}
                  >
                    {title}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </nav>
  )
}
