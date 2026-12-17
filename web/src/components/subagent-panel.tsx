import { useEffect, useRef } from "react"
import { ArrowLeftIcon, BotIcon, SquareIcon, XIcon } from "lucide-react"

import { ChatEntry, type SubagentLinks } from "@/components/chat-entry"
import { Markdown } from "@/components/markdown"
import { SubagentStatus, SubagentStatusIcon, subagentTitle } from "@/components/subagent-card"
import { ThinkingIndicator } from "@/components/thinking-indicator"
import { ToolGroup } from "@/components/tool-group"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { isSubagentActive, subagentWaiting, type Subagent } from "@/lib/agent"
import { groupToolCalls, type GroupEntry } from "@/lib/tool-groups"

interface SubagentPanelProps {
  subagent: Subagent
  links: SubagentLinks
  onAnswerPermission: (id: string, optionId: string | null) => void
  onStop: (id: string) => void
  onClose: () => void
}

/** A message between the subagent and the agent that started it (its task, its result). */
function Message({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-muted px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <Markdown text={text} images />
    </div>
  )
}

/**
 * The right panel for one subagent: its task, its whole conversation as it goes on (tool calls,
 * reasoning, questions to the user) and its result; it can be stopped on its own.
 */
export function SubagentPanel({ subagent, links, onAnswerPermission, onStop, onClose }: SubagentPanelProps) {
  const active = isSubagentActive(subagent)
  const { entries } = subagent
  const last = entries.at(-1)
  const lastText = entries.findLastIndex((entry) => entry.role !== "tool" && entry.role !== "thought")
  const parent = subagent.parent ? links.subagents[subagent.parent] : undefined
  // All subagents of the conversation, in the order they started (to switch between them).
  const all = Object.values(links.subagents)
  const title = subagentTitle(subagent)
  const heading = (
    <>
      <BotIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 truncate">{title}</span>
      {subagent.description && subagent.description !== title && (
        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
          {subagent.description}
        </span>
      )}
    </>
  )
  const quiet =
    last?.role === "thought" ||
    last?.role === "agent" ||
    last?.role === "subagent" ||
    (last?.role === "tool" && (last.call.status === "pending" || last.call.status === "in_progress"))

  // Follow its work while the user is at the bottom; leave them alone if they scrolled up.
  const bodyRef = useRef<HTMLDivElement>(null)
  const atBottomRef = useRef(true)
  useEffect(() => {
    const el = bodyRef.current
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight
  }, [subagent])
  useEffect(() => {
    atBottomRef.current = true
  }, [subagent.id])

  return (
    <section
      aria-label={`Subagent: ${title}`}
      className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-background"
    >
      <header className="flex items-start justify-between gap-2 border-b py-1.5 pr-1 pl-3">
        <div className="flex min-w-0 flex-col gap-0.5 pt-0.5">
          {parent && (
            <button
              type="button"
              onClick={() => links.onOpen(parent.id)}
              className="flex w-fit max-w-full items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeftIcon className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{subagentTitle(parent)}</span>
            </button>
          )}
          {all.length > 1 ? (
            <h2 className="flex min-w-0 items-center gap-2 font-medium">
              <Select
                items={all.map((a) => ({ value: a.id, label: subagentTitle(a) }))}
                value={subagent.id}
                onValueChange={(next) => {
                  if (typeof next === "string" && next !== subagent.id) links.onOpen(next)
                }}
              >
                <SelectTrigger
                  aria-label={`${title}. Show another subagent`}
                  title="Show another subagent"
                  className="-ml-1.5 h-auto max-w-full min-w-0 justify-start gap-2 border-transparent bg-transparent px-1.5 py-0.5 font-medium hover:bg-muted dark:bg-transparent dark:hover:bg-muted"
                >
                  {heading}
                </SelectTrigger>
                <SelectContent align="start" alignItemWithTrigger={false} className="w-auto max-w-96 min-w-64">
                  {all.map((a) => (
                    <SelectItem key={a.id} value={a.id} className="pl-2">
                      <SubagentStatusIcon subagent={a} />
                      <span className="min-w-0 truncate">
                        {a.parent && <span className="text-muted-foreground">↳ </span>}
                        {subagentTitle(a)}
                      </span>
                      {a.description && a.description !== subagentTitle(a) && (
                        <span className="text-xs text-muted-foreground">{a.description}</span>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="shrink-0 text-xs font-normal text-muted-foreground">
                {all.findIndex((a) => a.id === subagent.id) + 1} of {all.length}
              </span>
            </h2>
          ) : (
            <h2 className="flex min-w-0 items-center gap-2 font-medium">{heading}</h2>
          )}
          <div className="text-xs text-muted-foreground">
            <SubagentStatus subagent={subagent} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {active && subagent.canCancel && (
            <Button
              variant="outline"
              size="sm"
              title="Stop this subagent; the agent that started it goes on"
              onClick={() => onStop(subagent.id)}
            >
              <SquareIcon className="fill-current" />
              Stop
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close subagent panel"
            title="Hide the panel"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        </div>
      </header>
      <div
        ref={bodyRef}
        onScroll={(event) => {
          const el = event.currentTarget
          atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className="flex flex-col gap-3 p-3">
          {subagent.task && <Message label="Task" text={subagent.task} />}
          {groupToolCalls(entries).map((item) =>
            item.type === "tools" ? (
              <ToolGroup
                key={`tools-${item.indices[0]}`}
                entries={item.indices.map((i) => entries[i] as GroupEntry)}
                // Open while the subagent works and wrote nothing after it (as in App.tsx).
                live={active && item.indices[0] > lastText}
                onAnswerPermission={onAnswerPermission}
              />
            ) : (
              <ChatEntry
                key={item.index}
                entry={entries[item.index]}
                active={active && item.index === entries.length - 1}
                onAnswerPermission={onAnswerPermission}
                links={links}
              />
            )
          )}
          {active && !quiet && !subagentWaiting(subagent) && <ThinkingIndicator label="Working…" />}
          {subagent.result && <Message label="Result" text={subagent.result} />}
          {subagent.error && (
            <div role="alert" className="text-xs text-destructive">
              {subagent.error}
            </div>
          )}
          {!active && entries.length === 0 && !subagent.task && !subagent.result && (
            <p className="text-muted-foreground">Nothing to show yet.</p>
          )}
        </div>
      </div>
    </section>
  )
}
