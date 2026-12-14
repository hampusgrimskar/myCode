import { CheckIcon, ChevronRightIcon, ShieldCheckIcon, XIcon } from "lucide-react"

import { PermissionButtons } from "@/components/permission-card"
import { ProposalPreview } from "@/components/proposal-preview"
import { Spinner } from "@/components/ui/spinner"
import type { PermissionInfo, ToolCallInfo } from "@/lib/agent"
import { AUTO_ANSWER } from "@/lib/auto-approve"
import { ToolIcon } from "@/lib/tool-kinds"
import { cn } from "@/lib/utils"

function StatusLabel({
  call,
  awaitingAnswer,
}: {
  call: ToolCallInfo
  awaitingAnswer: boolean
}) {
  const finished = call.status === "completed" || call.status === "failed"
  // A non-zero exit code is shown either way: Kiro V2 reports a failing command as
  // "completed", Kiro V3 as "failed".
  if (finished && call.exitCode !== null && call.exitCode !== 0) {
    return (
      <span className="flex items-center gap-1 text-destructive">
        <XIcon className="size-3.5" aria-hidden /> Exit {call.exitCode}
      </span>
    )
  }
  // Finished: only the icon (the word for screen readers and as a tooltip).
  if (call.status === "failed") {
    return (
      <span title="Failed" className="flex items-center text-destructive">
        <XIcon className="size-3.5" aria-hidden />
        <span className="sr-only">Failed</span>
      </span>
    )
  }
  if (call.status === "completed") {
    return (
      <span title="Done" className="flex items-center">
        <CheckIcon className="size-3.5" aria-hidden />
        <span className="sr-only">Done</span>
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1">
      <Spinner className="size-3.5 motion-reduce:animate-none" aria-hidden />
      {awaitingAnswer ? "Needs approval" : "Running"}
    </span>
  )
}

function Diff({ diff }: { diff: ToolCallInfo["diffs"][number] }) {
  const lines = (text: string) =>
    (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n")
  return (
    <div className="overflow-hidden rounded border">
      <div className="border-b bg-muted px-2 py-1 font-mono text-xs break-all">
        {diff.path}
      </div>
      <pre className="overflow-x-auto py-1 font-mono text-xs">
        {diff.oldText !== null &&
          lines(diff.oldText).map((line, i) => (
            <div
              key={`-${i}`}
              className="bg-red-500/10 px-2 text-red-700 dark:text-red-400"
            >
              - {line}
            </div>
          ))}
        {lines(diff.newText).map((line, i) => (
          <div
            key={`+${i}`}
            className="bg-green-500/10 px-2 text-green-700 dark:text-green-400"
          >
            + {line}
          </div>
        ))}
      </pre>
    </div>
  )
}

/**
 * What the tool works on, after its name: the title without what the label already says ("Read
 * BACKLOG.md" after "Read" is "BACKLOG.md"), plus the command or file when the title lacks it.
 */
function ToolText({ call }: { call: ToolCallInfo }) {
  // Show the command or file too, unless the title already contains it (Kiro V2: "Running: echo hi").
  const detail = call.command ?? call.path
  let title: string | null = call.title
  if (call.tool) {
    // Kiro's titles are generic ("Read File", "Run Command"); the label says as much, so the file
    // or command is shown instead.
    const short =
      title.split(" ").length <= 3 && detail !== null && !title.includes(detail)
    if (
      title.toLowerCase() === call.tool.toLowerCase() ||
      (call.command && call.tool === "Shell") ||
      (short && title.toLowerCase().startsWith(call.tool.toLowerCase()))
    )
      title = null
    else if (title.startsWith(call.tool + " "))
      title = title.slice(call.tool.length + 1)
  }
  // Claude Code's titles name the file relative to the folder ("Read BACKLOG.md (1 - 5)").
  const fileName = call.path?.split("/").pop()
  const showDetail =
    detail !== null &&
    !(title ?? "").includes(detail) &&
    !(call.command === null && fileName && (title ?? "").includes(fileName))
  if (title === null) {
    return (
      <span className="min-w-0 flex-1 truncate font-mono">
        {detail ?? call.title}
      </span>
    )
  }
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <span className="min-w-0 truncate font-mono">{title}</span>
      {showDetail && (
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
          {detail}
        </span>
      )}
    </span>
  )
}

interface ToolCallEntryProps {
  call: ToolCallInfo
  /** The agent's permission request for this tool call, if it asked. */
  permission: { request: PermissionInfo; answer: string | null } | null
  onAnswer: (permissionId: string, optionId: string) => void
}

/** One tool call: icon, title and status; output or diff on click; approval buttons if asked. */
export function ToolCallEntry({
  call,
  permission,
  onAnswer,
}: ToolCallEntryProps) {
  const awaitingAnswer = permission !== null && permission.answer === null
  // Approved by the user's auto-approve rules: a shield in the header instead of a line below.
  const autoApproved = permission?.answer === AUTO_ANSWER
  // A command with the agent's description of it: the description is the title, and the command
  // shows when the card is opened.
  const described = call.description !== null && call.command !== null
  const hasDetails =
    call.output.length > 0 || call.diffs.length > 0 || described

  const header = (
    <>
      {call.tool ? (
        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs leading-none text-muted-foreground">
          {call.tool}
        </span>
      ) : (
        <ToolIcon
          kind={call.kind}
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden
        />
      )}
      {described ? (
        <span className="min-w-0 flex-1 truncate">{call.description}</span>
      ) : (
        <ToolText call={call} />
      )}
      {autoApproved && (
        <span
          role="img"
          aria-label="Approved automatically by your auto-approve settings"
          title="Approved automatically by your auto-approve settings"
          className="shrink-0 text-muted-foreground"
        >
          <ShieldCheckIcon className="size-3.5" aria-hidden />
        </span>
      )}
      <span className="shrink-0 text-xs text-muted-foreground">
        <StatusLabel call={call} awaitingAnswer={awaitingAnswer} />
      </span>
    </>
  )

  return (
    <div
      role="group"
      aria-label={`Tool call: ${call.title}`}
      className={cn("rounded-lg border", awaitingAnswer && "border-ring")}
    >
      {hasDetails ? (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 select-none [&::-webkit-details-marker]:hidden">
            <ChevronRightIcon
              className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
              aria-hidden
            />
            {header}
          </summary>
          <div className="flex flex-col gap-2 border-t px-3 py-2">
            {described && (
              <pre className="overflow-x-auto rounded bg-muted px-2 py-1 font-mono text-xs break-all whitespace-pre-wrap">
                <span className="text-muted-foreground select-none">$ </span>
                {call.command}
              </pre>
            )}
            {call.diffs.map((diff, i) => (
              <Diff key={i} diff={diff} />
            ))}
            {call.output && (
              <pre className="max-h-64 overflow-auto rounded bg-muted px-2 py-1 font-mono text-xs break-all whitespace-pre-wrap">
                {call.output}
              </pre>
            )}
            {call.truncated && (
              <div className="text-xs text-muted-foreground">
                Output cut off (too long).
              </div>
            )}
          </div>
        </details>
      ) : (
        <div className="flex items-center gap-2 px-3 py-2">
          <span className="size-3.5 shrink-0" aria-hidden />
          {header}
        </div>
      )}

      {/* What an edit would change, before the user answers. */}
      {awaitingAnswer && permission.request.proposal && (
        <div className="border-t px-3 py-2">
          <ProposalPreview proposal={permission.request.proposal} />
        </div>
      )}

      {permission && !autoApproved && (
        <div className="px-3 pt-2 pb-3">
          <PermissionButtons
            request={permission.request}
            answer={permission.answer}
            onAnswer={(optionId) => onAnswer(permission.request.id, optionId)}
          />
        </div>
      )}
    </div>
  )
}
