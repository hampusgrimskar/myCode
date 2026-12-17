import { useContext } from "react"
import { ChevronRightIcon, ShieldCheckIcon, XIcon } from "lucide-react"

import { FolderContext } from "@/components/image-thumb"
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
  // Failed: only the icon (the word for screen readers and as a tooltip).
  if (call.status === "failed") {
    return (
      <span title="Failed" className="flex items-center text-destructive">
        <XIcon className="size-3.5" aria-hidden />
        <span className="sr-only">Failed</span>
      </span>
    )
  }
  // Done is the usual case: nothing to see, only the word for screen readers.
  if (call.status === "completed") return <span className="sr-only">Done</span>
  return (
    <span className="flex items-center gap-1">
      <Spinner className="size-3.5 motion-reduce:animate-none" aria-hidden />
      {awaitingAnswer ? "Needs approval" : <span className="sr-only">Running</span>}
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
  // Paths inside the conversation's folder are shown relative to it.
  const folder = useContext(FolderContext)
  const short = (text: string) => (folder ? text.replaceAll(folder.replace(/\/$/, "") + "/", "") : text)
  // Show the command or file too, unless the title already contains it (Kiro V2: "Running: echo hi").
  const detail = call.command ?? (call.path && short(call.path))
  let title: string | null = short(call.title)
  if (call.tool) {
    // Kiro's titles are generic ("Read File", "Run Command"); the label says as much, so the file
    // or command is shown instead.
    const generic =
      title.split(" ").length <= 3 && detail !== null && !title.includes(detail)
    if (
      title.toLowerCase() === call.tool.toLowerCase() ||
      (call.command && call.tool === "Shell") ||
      (generic && title.toLowerCase().startsWith(call.tool.toLowerCase()))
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
      <span className="min-w-0 truncate font-mono">
        {detail ?? short(call.title)}
      </span>
    )
  }
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="min-w-0 truncate font-mono">{title}</span>
      {showDetail && (
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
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
        <span className="shrink-0 font-mono text-xs">{call.tool}</span>
      ) : (
        <ToolIcon kind={call.kind} className="size-3.5 shrink-0" aria-hidden />
      )}
      {described ? (
        <span className="min-w-0 truncate">{call.description}</span>
      ) : (
        <ToolText call={call} />
      )}
      {hasDetails && (
        <ChevronRightIcon
          className="size-3.5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
          aria-hidden
        />
      )}
      {autoApproved && (
        <span
          role="img"
          aria-label="Approved automatically by your auto-approve settings"
          title="Approved automatically by your auto-approve settings"
          className="shrink-0"
        >
          <ShieldCheckIcon className="size-3.5" aria-hidden />
        </span>
      )}
      <span className="ml-auto shrink-0 pl-2 text-xs">
        <StatusLabel call={call} awaitingAnswer={awaitingAnswer} />
      </span>
    </>
  )
  // One muted line like a thought ("Thought for 3 s"); a card with a border only while it waits
  // for the user's answer.
  const line = "flex min-w-0 items-center gap-1.5 text-muted-foreground"

  return (
    <div
      role="group"
      aria-label={`Tool call: ${call.title}`}
      className={cn("flex flex-col gap-1.5", awaitingAnswer && "rounded-lg border border-ring px-3 py-2")}
    >
      {hasDetails ? (
        <details className="group">
          <summary
            className={cn(
              line,
              "cursor-pointer list-none rounded outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"
            )}
          >
            {header}
          </summary>
          <div className="mt-1.5 flex flex-col gap-2 border-l-2 pl-3">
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
        <div className={line}>{header}</div>
      )}

      {/* What an edit would change, before the user answers. */}
      {awaitingAnswer && permission.request.proposal && (
        <ProposalPreview proposal={permission.request.proposal} />
      )}

      {permission && !autoApproved && (
        <div className={cn(!awaitingAnswer && "pl-5 text-xs")}>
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
