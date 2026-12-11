import { useEffect, useRef, useState } from "react"
import { PanelLeftIcon } from "lucide-react"

import { AgentChoice } from "@/components/agent-choice"
import { BranchPicker } from "@/components/branch-picker"
import { DirectoryPicker } from "@/components/directory-picker"
import { Logo } from "@/components/logo"
import { Markdown } from "@/components/markdown"
import { PermissionCard } from "@/components/permission-card"
import { PromptInput } from "@/components/prompt-input"
import { SessionSidebar } from "@/components/session-sidebar"
import { ThinkingIndicator } from "@/components/thinking-indicator"
import { ToolCallEntry } from "@/components/tool-call-entry"
import { Button } from "@/components/ui/button"
import { isWaitingForAnswer, useAgent, type ChatEntry } from "@/lib/agent"
import { cn } from "@/lib/utils"

interface EntryProps {
  entry: ChatEntry
  onAnswerPermission: (id: string, optionId: string | null) => void
}

function Entry({ entry, onAnswerPermission }: EntryProps) {
  switch (entry.role) {
    case "user":
      return (
        <div className="self-end max-w-[80%] rounded-lg bg-muted px-3 py-2">
          {entry.target && <div className="text-xs text-muted-foreground">To {entry.target}</div>}
          <div className="whitespace-pre-wrap">{entry.text}</div>
        </div>
      )
    case "agent":
      return <Markdown text={entry.text} />
    case "permission":
      return (
        <PermissionCard
          request={entry.request}
          answer={entry.answer}
          onAnswer={(optionId) => onAnswerPermission(entry.request.id, optionId)}
        />
      )
    case "tool":
      return (
        <ToolCallEntry call={entry.call} permission={entry.permission} onAnswer={onAnswerPermission} />
      )
    case "notice":
    case "error":
      return (
        <div
          role={entry.role === "error" ? "alert" : "status"}
          className={cn(
            "text-xs",
            entry.role === "error" ? "text-destructive" : "text-muted-foreground"
          )}
        >
          {entry.text}
        </div>
      )
  }
}

export function App() {
  const agent = useAgent()
  const { status, cwd, setCwd, entries, running, session, pending } = agent
  const connected = status === "connected"
  const waitingForAnswer = isWaitingForAnswer(entries)
  // A new, empty conversation: its agent and folder are chosen in the middle of the page.
  const isNew = connected && entries.length === 0 && !running && !agent.opening
  const folderPicker = (variant: "ghost" | "outline") => (
    <DirectoryPicker
      cwd={cwd}
      disabled={!connected || running || pending}
      onChange={setCwd}
      variant={variant}
      className={variant === "outline" ? "w-full" : undefined}
    />
  )
  // Open by default on wide windows only.
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia("(min-width: 1024px)").matches)
  // A running tool shows its own spinner, so no "Thinking…" below it.
  const last = entries.at(-1)
  const toolRunning =
    last?.role === "tool" && (last.call.status === "pending" || last.call.status === "in_progress")

  // Follow new messages while the user is at the bottom; leave them alone if they scrolled up.
  const conversationRef = useRef<HTMLElement>(null)
  const atBottomRef = useRef(true)
  useEffect(() => {
    const el = conversationRef.current
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight
  }, [entries, running])

  return (
    <div className="relative isolate flex h-svh flex-col gap-4 p-6 text-sm">
      {/* The shade behind the sessions panel, the full height of the window (the logo and the
          panel button sit on it). It is as wide as the panel plus the page padding on both sides
          and slides out with it. */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 -z-10 w-72 border-r border-sidebar-border bg-sidebar transition-transform duration-200 ease-out motion-reduce:transition-none",
          !sidebarOpen && "-translate-x-full"
        )}
      />
      {/* The header spans the window; the conversation stays a readable column. */}
      <header className="flex items-center justify-between gap-4">
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            className="hover:bg-sidebar-accent"
            aria-label={sidebarOpen ? "Hide sessions" : "Show sessions"}
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <PanelLeftIcon />
          </Button>
          <h1 className="shrink-0">
            <Logo className="h-6 w-auto" />
          </h1>
        </div>
        {/* Takes the rest of the row; a long path is cut off rather than pushing into the title.
            In a new conversation the folder is picked in the middle, with the agent. */}
        <div className="flex min-w-0 flex-1 justify-end">{!isNew && folderPicker("ghost")}</div>
      </header>

      <div className="flex min-h-0 flex-1 gap-6">
        {/* Slides in and out: the width (and the gap, via the margin) animate to 0 while the
            list slides left; closed, it is inert so it cannot be focused. */}
        <div
          inert={!sidebarOpen}
          className={cn(
            "shrink-0 overflow-hidden transition-[width,margin-right,opacity] duration-200 ease-out motion-reduce:transition-none",
            sidebarOpen ? "w-60 opacity-100" : "-mr-6 w-0 opacity-0"
          )}
        >
          <div
            className={cn(
              "h-full w-60 transition-transform duration-200 ease-out motion-reduce:transition-none",
              !sidebarOpen && "-translate-x-full"
            )}
          >
            <SessionSidebar
              sessions={agent.sessions}
              connectors={agent.connectors}
              current={session}
              cwd={cwd}
              disabled={!connected || running || pending}
              onNew={agent.newSession}
              onOpen={agent.openSession}
            />
          </div>
        </div>
        {/* The rest of the window up to its right edge (-mr-6 undoes the page padding), so the
            conversation scrolls anywhere right of the sidebar, with the scrollbar at the edge.
            Its content and the prompt stay a centred column (pr-6 keeps them where they were).
            min-w-0: may shrink below its widest line (code, paths) when the sidebar opens. */}
        <div className="-mr-6 flex min-h-0 min-w-0 flex-1 flex-col gap-4">
          {status === "no token" && (
            <p className="mx-auto w-full max-w-3xl pr-6 text-muted-foreground">
              Open the link with <span className="font-mono">#token=</span> that the server prints
              on startup.
            </p>
          )}

          <main
            ref={conversationRef}
            onScroll={(event) => {
              const el = event.currentTarget
              atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
            }}
            aria-label="Conversation"
            className="min-h-0 flex-1 overflow-y-auto pr-6"
          >
            {/* A new, empty conversation: choose its agent (fixed from the first prompt on). */}
            {isNew && (
              <div className="mx-auto flex min-h-full w-full max-w-3xl items-center justify-center">
                <AgentChoice
                  connectors={agent.connectors}
                  selectedId={agent.connector?.id ?? null}
                  session={session}
                  startErrors={agent.startErrors}
                  disabled={!connected}
                  onSelect={agent.selectConnector}
                  folderPicker={folderPicker("outline")}
                />
              </div>
            )}
            <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3">
              {entries.map((entry, index) => (
                <Entry key={index} entry={entry} onAnswerPermission={agent.answerPermission} />
              ))}
              {/* No "Thinking…" while the agent waits for an answer or is already writing. */}
              {running && !waitingForAnswer && !toolRunning && last?.role !== "agent" && (
                <ThinkingIndicator label={agent.stopping ? "Stopping…" : "Thinking…"} />
              )}
            </div>
          </main>

          <div className="pr-6">
            <div className="mx-auto w-full max-w-3xl">
              {agent.gitBranch && (
                <div className="flex min-w-0 pb-1">
                  <BranchPicker
                    branch={agent.gitBranch}
                    branches={agent.gitBranches}
                    disabled={!connected || running || pending}
                    onSwitch={agent.switchBranch}
                  />
                </div>
              )}
              <PromptInput
                pickers={{
                  connectorName: agent.connector?.name ?? null,
                  options: session?.options ?? null,
                  onOptionChange: agent.setOption,
                  locked: !connected || running || pending,
                }}
                disabled={!connected}
                running={running}
                stopping={agent.stopping}
                onStop={agent.stop}
                onSubmit={agent.send}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default App
