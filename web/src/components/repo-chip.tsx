import { ChevronDownIcon, GitBranchIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { RepoInfo } from "@/lib/agent"

/**
 * The changes of the conversation's repositories, above the prompt: "+120 −30", with "in 2 repos"
 * when more than one has changes. A click opens or closes the Git panel.
 */
export function RepoChip({ repos, open, onToggle }: { repos: RepoInfo[]; open: boolean; onToggle: () => void }) {
  const changed = repos.filter((repo) => repo.files > 0)
  const files = changed.reduce((sum, repo) => sum + repo.files, 0)
  const added = changed.reduce((sum, repo) => sum + repo.added, 0)
  const removed = changed.reduce((sum, repo) => sum + repo.removed, 0)
  const more = changed.some((repo) => repo.truncated) ? "+" : ""
  const where = changed.length > 1 ? ` in ${changed.length} repos` : ""
  const summary =
    files > 0 ? `${files}${more} changed file${files === 1 ? "" : "s"}, ${added} lines added, ${removed} removed${where}` : ""
  return (
    <Tooltip>
      <TooltipTrigger
        delay={300}
        render={
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={open}
            aria-label={!summary ? "No changes. Show the Git panel" : `${summary}. Review them`}
            onClick={onToggle}
            className="shrink-0 font-mono text-muted-foreground hover:text-foreground"
          />
        }
      >
        {!summary ? (
          "No changes"
        ) : (
          <>
            {/* Binary files only: no lines to count, so the files are. */}
            {added === 0 && removed === 0 && `${files}${more} changed`}
            {added > 0 && <span className="text-green-600 dark:text-green-400">+{added}</span>}
            {removed > 0 && <span className="text-red-600 dark:text-red-400">−{removed}</span>}
            {where && <span>{where}</span>}
          </>
        )}
      </TooltipTrigger>
      {/* Like a menu (light in the light theme, dark in the dark one), not the inverted tooltip. */}
      <TooltipContent
        side="top"
        align="start"
        className="max-w-xs bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10"
      >
        {repos.length === 0 ? (
          "No repositories"
        ) : (
          <ul className="flex flex-col gap-1.5">
            {repos.map((repo) => (
              <li key={repo.root} className="min-w-0">
                {/* The repository and its branch, then its changes below. */}
                <div className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 font-medium">{repo.name}</span>
                  {repo.branch && (
                    <span className="flex min-w-0 items-center gap-1 font-mono text-muted-foreground">
                      <GitBranchIcon aria-hidden className="size-3 shrink-0" />
                      <span className="truncate">{repo.branch}</span>
                    </span>
                  )}
                </div>
                <div className="font-mono">
                  {repo.files === 0 ? (
                    <span className="text-muted-foreground">clean</span>
                  ) : (
                    <>
                      <span className="text-green-600 dark:text-green-400">+{repo.added}</span>{" "}
                      <span className="text-red-600 dark:text-red-400">−{repo.removed}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        in {repo.files}
                        {repo.truncated ? "+" : ""} file{repo.files === 1 ? "" : "s"}
                      </span>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </TooltipContent>
    </Tooltip>
  )
}

/** The repository the Commit, History and Stash tabs work on, when the conversation has several. */
export function RepoSelect({
  repos,
  selected,
  onSelect,
}: {
  repos: RepoInfo[]
  selected: string | null
  onSelect: (root: string) => void
}) {
  const current = repos.find((repo) => repo.root === selected)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        title={current ? `${current.root}: the repository these tabs work on` : "The repository these tabs work on"}
        // A fixed width (narrower in a narrow Git panel), so the tabs beside it stay in place when another repository is picked.
        className="flex h-7 w-40 shrink-0 @max-[520px]:w-28 items-center justify-between gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground aria-expanded:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <span className="min-w-0 truncate">{current?.name ?? "Repository"}</span>
        <ChevronDownIcon aria-hidden className="size-3 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-56 max-w-sm">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Repository</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={selected ?? ""} onValueChange={(root: string) => root !== selected && onSelect(root)}>
            {repos.map((repo) => (
              <DropdownMenuRadioItem key={repo.root} value={repo.root} title={repo.root} closeOnClick>
                <span className="min-w-0 truncate">{repo.name}</span>
                {repo.branch && <span className="truncate font-mono text-xs text-muted-foreground">{repo.branch}</span>}
                <span className="ml-auto pl-3 font-mono text-xs text-muted-foreground">
                  {repo.files === 0 ? "clean" : `${repo.files}${repo.truncated ? "+" : ""}`}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
