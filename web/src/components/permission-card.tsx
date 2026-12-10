import {
  FileTextIcon,
  PencilIcon,
  ShieldQuestionIcon,
  TerminalIcon,
  type LucideIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import type { PermissionInfo } from "@/lib/agent"

// ACP tool kinds; anything else gets the generic icon.
const KIND_ICONS: Record<string, LucideIcon> = {
  execute: TerminalIcon,
  edit: PencilIcon,
  delete: PencilIcon,
  move: PencilIcon,
  read: FileTextIcon,
}

// ACP option kinds: allow_once, allow_always, reject_once, reject_always.
function variantFor(kind: string) {
  if (kind === "allow_once") return "default" as const
  if (kind === "allow_always") return "secondary" as const
  return "outline" as const
}

interface PermissionCardProps {
  request: PermissionInfo
  /** Name of the chosen option, "withdrawn", or null while unanswered. */
  answer: string | null
  onAnswer: (optionId: string) => void
}

/** The agent asks to run a tool; one button per option the agent offered. */
export function PermissionCard({ request, answer, onAnswer }: PermissionCardProps) {
  const Icon = (request.kind && KIND_ICONS[request.kind]) || ShieldQuestionIcon
  // Kiro's titles already contain the command ("Running: echo hi"); show it only if not.
  const showCommand = request.command && !request.title.includes(request.command)

  return (
    <div
      role="group"
      aria-label={`Permission request: ${request.title}`}
      className="flex flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">The agent wants to</div>
          <div className="font-mono break-all">{request.title}</div>
          {showCommand && (
            <pre className="mt-1 overflow-x-auto rounded bg-muted px-2 py-1 font-mono text-xs">
              {request.command}
            </pre>
          )}
        </div>
      </div>

      {answer === null ? (
        <div className="flex flex-wrap gap-2">
          {request.options.map((option) => (
            <Button
              key={option.id}
              size="sm"
              variant={variantFor(option.kind)}
              onClick={() => onAnswer(option.id)}
            >
              {option.name}
            </Button>
          ))}
        </div>
      ) : (
        <div role="status" className="text-xs text-muted-foreground">
          {answer === "withdrawn" ? "The agent withdrew this request." : `You answered: ${answer}`}
        </div>
      )}
    </div>
  )
}
