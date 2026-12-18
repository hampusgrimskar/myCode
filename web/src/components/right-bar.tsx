import { BotIcon, FilesIcon, GitBranchIcon, SquareTerminalIcon, TableOfContentsIcon } from "lucide-react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { formatBinding, useKeybinds } from "@/lib/keybinds"
import { cn } from "@/lib/utils"

export type RightPanel = "git" | "files" | "terminal" | "subagent" | "outline"

interface RightBarProps {
  /** The panels that are shown (one per pane at most). */
  active: RightPanel[]
  /** The git panel needs a repository: without one its button is left out. */
  hasGit: boolean
  /** Files changed since the last commit, shown on the git button. */
  changed: number
  /** The conversation's working set: files written (on the button) and in all; none: no button. */
  filesWritten: number
  files: number
  /** Subagents of the conversation, and how many of them work; none: no subagent button. */
  subagents: number
  subagentsWorking: number
  /** The conversation has prompts: the outline button is shown. */
  outline: boolean
  onToggle: (panel: RightPanel) => void
}

function BarButton({
  panel,
  label,
  name,
  hint,
  active,
  onClick,
  children,
}: {
  panel: RightPanel
  label: string
  /** What the tooltip calls the panel, and what is in it. */
  name: string
  hint: string
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  const binding = useKeybinds()[panel]
  return (
    <Tooltip>
      <TooltipTrigger
        delay={300}
        render={
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={label}
            aria-pressed={active}
            onClick={onClick}
            className={cn(
              "relative size-10 rounded-lg [&_svg:not([class*='size-'])]:size-5",
              active && "bg-muted"
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="left">
        <span className="flex items-baseline justify-between gap-3">
          <span className="font-medium">{name}</span>
          {binding && <kbd className="font-sans opacity-70">{formatBinding(binding)}</kbd>}
        </span>
        <span className="block opacity-70">{hint}</span>
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * The narrow bar at the right edge of the window: one button per panel that can open on the
 * right (Git, Terminal, the conversation's Outline, and Subagents once the agent started one).
 */
export function RightBar({ active, hasGit, changed, filesWritten, files, subagents, subagentsWorking, outline, onToggle }: RightBarProps) {
  return (
    <nav
      aria-label="Panels"
      className="flex w-14 shrink-0 flex-col items-center gap-1 border-l border-sidebar-border pt-1.5 islands:w-11 islands:border-l-0 islands:pt-0.5"
    >
      {hasGit && (
        <BarButton
          panel="git"
          label={active.includes("git") ? "Hide git" : "Show git"}
          name="Git"
          hint={changed > 0 ? `${changed} changed file${changed === 1 ? "" : "s"} · history · stash` : "Changes, history and stash"}
          active={active.includes("git")}
          onClick={() => onToggle("git")}
        >
          <GitBranchIcon />
          {changed > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] leading-4 text-primary-foreground">
              {changed > 99 ? "99+" : changed}
            </span>
          )}
        </BarButton>
      )}
      {files > 0 && (
        <BarButton
          panel="files"
          label={active.includes("files") ? "Hide files" : "Show files"}
          name="Files"
          hint={`${filesWritten} written · ${files - filesWritten} read or pinned`}
          active={active.includes("files")}
          onClick={() => onToggle("files")}
        >
          <FilesIcon />
          {filesWritten > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] leading-4 text-primary-foreground">
              {filesWritten > 99 ? "99+" : filesWritten}
            </span>
          )}
        </BarButton>
      )}
      <BarButton
        panel="terminal"
        label={active.includes("terminal") ? "Hide terminal" : "Show terminal"}
        name="Terminal"
        hint="A shell in the conversation's folder"
        active={active.includes("terminal")}
        onClick={() => onToggle("terminal")}
      >
        <SquareTerminalIcon />
      </BarButton>
      {outline && (
        <BarButton
          panel="outline"
          label={active.includes("outline") ? "Hide outline" : "Show outline"}
          name="Outline"
          hint="The prompts of this conversation (Alt+↑ / ↓)"
          active={active.includes("outline")}
          onClick={() => onToggle("outline")}
        >
          <TableOfContentsIcon />
        </BarButton>
      )}
      {subagents > 0 && (
        <BarButton
          panel="subagent"
          label={active.includes("subagent") ? "Hide subagents" : "Show subagents"}
          name="Subagents"
          hint={subagentsWorking > 0 ? `${subagentsWorking} of ${subagents} working` : `${subagents} started by the agent`}
          active={active.includes("subagent")}
          onClick={() => onToggle("subagent")}
        >
          <BotIcon />
          {subagentsWorking > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] leading-4 text-primary-foreground">
              {subagentsWorking}
            </span>
          )}
        </BarButton>
      )}
    </nav>
  )
}
