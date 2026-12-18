import { BotIcon, FilesIcon, GitBranchIcon, PanelRightIcon, TableOfContentsIcon } from "lucide-react"
import type { ReactNode } from "react"

import { SubagentStatus, SubagentStatusIcon, subagentTitle } from "@/components/subagent-card"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Subagent } from "@/lib/agent"
import { formatBinding, useKeybinds } from "@/lib/keybinds"
import { cn } from "@/lib/utils"

/** What the side panel can show; one at a time, picked by the icons across its top. */
export type SideView = "git" | "files" | "outline" | "subagent"

const VIEWS: Record<SideView, { name: string; icon: typeof BotIcon }> = {
  git: { name: "Git", icon: GitBranchIcon },
  files: { name: "Files", icon: FilesIcon },
  outline: { name: "Outline", icon: TableOfContentsIcon },
  subagent: { name: "Subagents", icon: BotIcon },
}

/** A view the panel offers now: what its icon says in its tooltip and badge. */
export interface SideViewInfo {
  id: SideView
  /** Under the name in the tooltip. */
  hint: string
  /** On the icon; none or 0: no badge. */
  badge?: number
}

/** The drawer icon that opens and closes the side panel, like the sessions toggle on the left. */
export function SidePanelToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="shrink-0 hover:bg-sidebar-accent"
      aria-label={open ? "Hide the side panel" : "Show the side panel"}
      aria-expanded={open}
      title={open ? "Hide the side panel" : "Show the side panel"}
      onClick={onToggle}
    >
      <PanelRightIcon />
    </Button>
  )
}

/**
 * The panel at the right of the window: the views it offers as icons across its top (with a
 * count where there is one), the drawer icon that hides it, and the chosen view below.
 */
export function SidePanel({
  views,
  view,
  onView,
  onClose,
  children,
}: {
  views: SideViewInfo[]
  view: SideView
  onView: (view: SideView) => void
  onClose: () => void
  children: ReactNode
}) {
  const keys = useKeybinds()
  return (
    <aside aria-label="Side panel" className="flex h-full min-w-0 flex-col">
      <header className="flex h-10 shrink-0 items-center gap-1 px-1.5 pt-1.5 pb-0.5 islands:pt-0">
        <div role="tablist" aria-label="Side panel views" className="flex min-w-0 flex-1 items-center gap-0.5">
          {views.map(({ id, hint, badge }) => {
            const { name, icon: Icon } = VIEWS[id]
            const binding = keys[id]
            return (
              <Tooltip key={id}>
                <TooltipTrigger
                  delay={300}
                  render={
                    <button
                      type="button"
                      role="tab"
                      aria-selected={view === id}
                      aria-label={name}
                      onClick={() => onView(id)}
                      className={cn(
                        "relative flex size-8 shrink-0 items-center justify-center rounded-md outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50",
                        view === id ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:text-foreground"
                      )}
                    />
                  }
                >
                  <Icon className="size-4" aria-hidden />
                  {badge ? (
                    <span className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] leading-4 text-primary-foreground">
                      {badge > 99 ? "99+" : badge}
                    </span>
                  ) : null}
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{name}</span>
                    {binding && <kbd className="font-sans opacity-70">{formatBinding(binding)}</kbd>}
                  </span>
                  <span className="block opacity-70">{hint}</span>
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
        <SidePanelToggle open onToggle={onClose} />
      </header>
      <div className="min-h-0 flex-1 overflow-hidden bg-background islands:rounded-xl islands:border">{children}</div>
    </aside>
  )
}

/** The Subagents view: every subagent of the conversation; a click shows its work in a tab. */
export function SubagentList({
  subagents,
  selected,
  onOpen,
}: {
  subagents: Subagent[]
  /** The one shown in a tab now, if any. */
  selected: string | null
  onOpen: (id: string) => void
}) {
  if (subagents.length === 0) {
    return <p className="p-3 text-xs text-muted-foreground">The agent has not started any subagents.</p>
  }
  return (
    <ul aria-label="Subagents" className="flex h-full flex-col gap-0.5 overflow-y-auto p-1.5">
      {subagents.map((subagent) => (
        <li key={subagent.id}>
          <button
            type="button"
            aria-current={subagent.id === selected ? "true" : undefined}
            onClick={() => onOpen(subagent.id)}
            className={cn(
              "flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
              subagent.id === selected && "bg-muted"
            )}
          >
            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
              <SubagentStatusIcon subagent={subagent} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate">{subagentTitle(subagent)}</span>
              <span className="truncate text-xs text-muted-foreground">
                <SubagentStatus subagent={subagent} />
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
