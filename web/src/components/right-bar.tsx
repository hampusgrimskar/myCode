import { BotIcon, SquareTerminalIcon } from "lucide-react"
import type { ReactNode } from "react"

import { GitIcon } from "@/components/git-icon"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export type RightPanel = "git" | "terminal" | "subagent"

interface RightBarProps {
  /** The panel that is open, if any. */
  active: RightPanel | null
  /** The git panel needs a repository: without one its button is left out. */
  hasGit: boolean
  /** Files changed since the last commit, shown on the git button. */
  changed: number
  /** Subagents of the conversation, and how many of them work; none: no subagent button. */
  subagents: number
  subagentsWorking: number
  onToggle: (panel: RightPanel) => void
}

function BarButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={onClick}
      className={cn(
        "relative size-12 rounded-xl hover:bg-sidebar-accent [&_svg:not([class*='size-'])]:size-7",
        active && "bg-sidebar-accent"
      )}
    >
      {children}
    </Button>
  )
}

/**
 * The narrow bar at the right edge of the window: one button per panel that can open on the
 * right (Git, Terminal, and Subagents once the agent started one). It sits on its own shade like the sessions panel on the left.
 */
export function RightBar({ active, hasGit, changed, subagents, subagentsWorking, onToggle }: RightBarProps) {
  return (
    <nav
      aria-label="Panels"
      className="absolute top-6 right-0 flex w-14 flex-col items-center gap-1"
    >
      {hasGit && (
        <BarButton
          label={active === "git" ? "Hide git" : "Show git"}
          active={active === "git"}
          onClick={() => onToggle("git")}
        >
          <GitIcon className="size-7" />
          {changed > 0 && (
            <span className="absolute top-0.5 right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] leading-4 text-primary-foreground">
              {changed > 99 ? "99+" : changed}
            </span>
          )}
        </BarButton>
      )}
      <BarButton
        label={active === "terminal" ? "Hide terminal" : "Show terminal"}
        active={active === "terminal"}
        onClick={() => onToggle("terminal")}
      >
        <SquareTerminalIcon />
      </BarButton>
      {subagents > 0 && (
        <BarButton
          label={active === "subagent" ? "Hide subagents" : "Show subagents"}
          active={active === "subagent"}
          onClick={() => onToggle("subagent")}
        >
          <BotIcon />
          {subagentsWorking > 0 && (
            <span className="absolute top-0.5 right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] leading-4 text-primary-foreground">
              {subagentsWorking}
            </span>
          )}
        </BarButton>
      )}
    </nav>
  )
}
