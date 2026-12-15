import { GitForkIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/**
 * Below the last entry of a turn: copies the conversation up to there into a new session
 * (useAgent's `fork`), which then opens. Disabled while a reply runs or a session starts.
 */
export function ForkButton({
  point,
  disabled,
  onFork,
}: {
  point: number
  disabled: boolean
  onFork: (point: number) => void
}) {
  return (
    <div className="-mt-2 flex">
      <Tooltip>
        <TooltipTrigger
          delay={300}
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Fork from here"
              disabled={disabled}
              onClick={() => onFork(point)}
              className="text-muted-foreground hover:text-foreground"
            />
          }
        >
          <GitForkIcon aria-hidden />
        </TooltipTrigger>
        <TooltipContent side="bottom" align="start">
          <span className="block font-medium">Fork from here</span>
          <span className="block opacity-70">A new session with the conversation up to this point</span>
        </TooltipContent>
      </Tooltip>
    </div>
  )
}
